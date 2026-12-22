/**
 * Synthetic health & security monitor for bingethinkers.com.
 *
 * Usage:
 *   node scripts/monitor.mjs [--url=https://bingethinkers.com] [--retries=1] [--retry-delay=60] [--report-file=report.json] [--quick]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import tls from 'node:tls'

function parseArgs(argv) {
  const args = {
    url: process.env.SITE_URL || 'https://bingethinkers.com',
    retries: 1,
    retryDelay: 60,
    reportFile: '',
    quick: false,
  }
  for (const arg of argv) {
    if (arg === '--quick') {
      args.quick = true
      args.retries = 0
      args.retryDelay = 0
    } else if (arg.startsWith('--url=')) {
      args.url = arg.slice('--url='.length)
    } else if (arg.startsWith('--retries=')) {
      args.retries = Math.max(0, Number(arg.slice('--retries='.length)) || 0)
    } else if (arg.startsWith('--retry-delay=')) {
      args.retryDelay = Math.max(0, Number(arg.slice('--retry-delay='.length)) || 0)
    } else if (arg.startsWith('--report-file=')) {
      args.reportFile = arg.slice('--report-file='.length)
    }
  }
  args.url = args.url.replace(/\/+$/, '')
  return args
}

const FETCH_TIMEOUT_MS = 15_000

async function timedFetch(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  const started = Date.now()
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'user-agent': 'bingethinkers-site-monitor/1.0',
        ...(options.headers || {}),
      },
    })
    return { response, durationMs: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

function checkTls(hostname, port = 443) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      { host: hostname, port, servername: hostname, timeout: FETCH_TIMEOUT_MS },
      () => {
        try {
          if (!socket.authorized) {
            reject(new Error(`TLS certificate unauthorized: ${socket.authorizationError}`))
            return
          }
          const cert = socket.getPeerCertificate()
          if (!cert?.valid_to) {
            reject(new Error('Could not read TLS certificate expiry'))
            return
          }
          const expiresAt = new Date(cert.valid_to)
          const daysRemaining = Math.floor((expiresAt.getTime() - Date.now()) / 86_400_000)
          if (daysRemaining < 14) {
            reject(new Error(`TLS certificate expires in ${daysRemaining} days (${cert.valid_to})`))
            return
          }
          resolve(`Valid (${daysRemaining} days remaining)`)
        } finally {
          socket.end()
        }
      },
    )
    socket.on('timeout', () => {
      socket.destroy()
      reject(new Error('TLS handshake timed out'))
    })
    socket.on('error', reject)
  })
}

async function runCheck(name, fn) {
  const started = Date.now()
  try {
    const detail = await fn()
    return { name, ok: true, detail: detail || 'OK', durationMs: Date.now() - started }
  } catch (error) {
    return {
      name,
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - started,
    }
  }
}

function checkUpcomingScheduleWarning() {
  const eventsPath = 'data/events.json'
  if (!existsSync(eventsPath)) return null
  try {
    const parsed = JSON.parse(readFileSync(eventsPath, 'utf8'))
    const events = Array.isArray(parsed?.events) ? parsed.events : []
    const now = new Date()
    const today = now.toISOString().slice(0, 10)
    const in14Days = new Date(now.getTime() + 14 * 86_400_000).toISOString().slice(0, 10)

    const hasActiveSeries = events.some((e) => {
      if (e.cancelled) return false
      const r = e.recurrence
      if (!r) return false
      if (r.type === 'once') return r.date >= today && r.date <= in14Days
      if (r.type === 'custom') return (r.dates || []).some((d) => d >= today && d <= in14Days)
      const startsBeforeWindowEnd = !e.startDate || e.startDate <= in14Days
      const endsAfterToday = !e.endDate || e.endDate >= today
      return startsBeforeWindowEnd && endsAfterToday
    })

    if (!hasActiveSeries) {
      return {
        name: 'Schedule freshness',
        detail: `No active trivia nights found in data/events.json between ${today} and ${in14Days}.`,
      }
    }
  } catch {
    return null
  }
  return null
}

async function runSuite(baseUrl) {
  const parsedBase = new URL(baseUrl)
  const checks = []
  const warnings = []

  const pages = [
    { path: '/', marker: 'Binge Thinkers' },
    { path: '/contact/', marker: 'Book & Contact' },
    { path: '/our-story/', marker: 'Our Story' },
    { path: '/testimonials/', marker: 'Testimonials' },
    { path: '/faq/', marker: 'Frequently Asked Questions' },
    { path: '/privacy/', marker: 'Privacy Policy' },
  ]

  for (const page of pages) {
    checks.push(
      await runCheck(`Page ${page.path}`, async () => {
        const { response } = await timedFetch(`${baseUrl}${page.path}`)
        if (response.status !== 200) throw new Error(`Expected HTTP 200, got ${response.status}`)
        const html = await response.text()
        if (!html.includes(page.marker)) {
          throw new Error(`Response missing expected marker "${page.marker}"`)
        }
        if (page.path === '/') {
          const hsts = response.headers.get('strict-transport-security') || ''
          const nosniff = response.headers.get('x-content-type-options') || ''
          const csp = response.headers.get('content-security-policy') || ''
          if (!hsts.includes('max-age=')) throw new Error('Missing Strict-Transport-Security header')
          if (nosniff.toLowerCase() !== 'nosniff') throw new Error('Missing X-Content-Type-Options: nosniff')
          if (!csp.includes("frame-ancestors 'self'") || !csp.includes("object-src 'none'")) {
            throw new Error(`Unexpected public CSP header: ${csp || '(missing)'}`)
          }
        }
        return `HTTP 200 (${html.length} bytes)`
      }),
    )
  }

  checks.push(
    await runCheck('Admin page & security headers (/admin/)', async () => {
      const { response } = await timedFetch(`${baseUrl}/admin/`)
      if (response.status !== 200) throw new Error(`Expected HTTP 200, got ${response.status}`)
      const xfo = response.headers.get('x-frame-options') || ''
      const robots = response.headers.get('x-robots-tag') || ''
      const csp = response.headers.get('content-security-policy') || ''
      if (xfo.toUpperCase() !== 'DENY') throw new Error(`Expected X-Frame-Options: DENY, got "${xfo}"`)
      if (!robots.toLowerCase().includes('noindex')) throw new Error(`Missing noindex X-Robots-Tag`)
      if (!csp.includes("frame-ancestors 'none'") || !csp.includes('https://api.github.com')) {
        throw new Error(`Unexpected admin CSP header: ${csp || '(missing)'}`)
      }
      return 'HTTP 200 + DENY/CSP/noindex verified'
    }),
  )

  checks.push(
    await runCheck('Admin config (/admin/editor-config.json)', async () => {
      const { response } = await timedFetch(`${baseUrl}/admin/editor-config.json`)
      if (response.status !== 200) throw new Error(`Expected HTTP 200, got ${response.status}`)
      const cfg = await response.json()
      if (cfg?.repo !== 'FranekKimono/bingethinkers.com') {
        throw new Error(`Unexpected repo: ${cfg?.repo}`)
      }
      if (cfg?.oauthBase !== baseUrl) {
        throw new Error(`Expected oauthBase=${baseUrl}, got ${cfg?.oauthBase}`)
      }
      return `branch=${cfg.branch}, oauthBase=${cfg.oauthBase}`
    }),
  )

  checks.push(
    await runCheck('OAuth Worker (/api/auth)', async () => {
      const { response } = await timedFetch(`${baseUrl}/api/auth`, { redirect: 'manual' })
      if (response.status !== 200) throw new Error(`Expected HTTP 200, got ${response.status}`)
      const setCookie = response.headers.get('set-cookie') || ''
      const csp = response.headers.get('content-security-policy') || ''
      const html = await response.text()
      if (!setCookie.includes('bt_oauth_state=') || !/httponly/i.test(setCookie)) {
        throw new Error('Missing HttpOnly bt_oauth_state cookie')
      }
      if (!csp.includes("'nonce-")) {
        throw new Error('Missing CSP nonce header on /api/auth')
      }
      const expectedCallback = encodeURIComponent(`${baseUrl}/api/callback`)
      if (!html.includes('https://github.com/login/oauth/authorize') || !html.includes(`redirect_uri=${expectedCallback}`)) {
        throw new Error('OAuth redirect URL missing expected GitHub authorize URL or callback')
      }
      return 'HTTP 200 + state cookie + CSP nonce + redirect_uri verified'
    }),
  )

  checks.push(
    await runCheck('Contact Worker (/api/contact honeypot + CSRF)', async () => {
      const { response: okRes } = await timedFetch(`${baseUrl}/api/contact`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
        },
        body: JSON.stringify({
          name: 'Site Monitor',
          email: 'monitor@bingethinkers.com',
          message: 'Automated non-destructive check',
          confirm: 'site-monitor-honeypot',
        }),
      })
      if (okRes.status !== 200) throw new Error(`Honeypot POST expected 200, got ${okRes.status}`)
      const data = await okRes.json().catch(() => null)
      if (!data?.success) throw new Error('Honeypot POST did not return { success: true }')

      const { response: blockedRes } = await timedFetch(`${baseUrl}/api/contact`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
        },
        body: JSON.stringify({
          name: 'Cross Origin Check',
          email: 'monitor@bingethinkers.com',
          message: 'Should be blocked',
        }),
      })
      if (blockedRes.status !== 403) {
        throw new Error(`Cross-origin POST expected 403, got ${blockedRes.status}`)
      }
      return 'Honeypot 200 + cross-origin 403 verified'
    }),
  )

  checks.push(
    await runCheck('Worker health (/api/health)', async () => {
      const { response } = await timedFetch(`${baseUrl}/api/health`)
      if (response.status !== 200) throw new Error(`Expected HTTP 200, got ${response.status}`)
      const data = await response.json().catch(() => null)
      if (!data?.ok) throw new Error(`Expected { ok: true }, got ${JSON.stringify(data)}`)
      return 'Required runtime secrets bound'
    }),
  )

  if (parsedBase.protocol === 'https:') {
    checks.push(
      await runCheck('HTTP -> HTTPS redirect', async () => {
        const { response } = await timedFetch(`http://${parsedBase.host}/`, { redirect: 'manual' })
        const location = response.headers.get('location') || ''
        if (![301, 308].includes(response.status) || !location.startsWith(`https://${parsedBase.host}`)) {
          throw new Error(`Expected 301/308 to https://${parsedBase.host}, got ${response.status} -> ${location}`)
        }
        return `${response.status} -> ${location}`
      }),
    )

    checks.push(
      await runCheck('TLS certificate', async () => {
        return checkTls(parsedBase.hostname, Number(parsedBase.port) || 443)
      }),
    )

    // Advisory check for www -> apex redirect (does not trigger outage/rollback).
    const wwwResult = await runCheck('www -> apex redirect (advisory)', async () => {
      const { response } = await timedFetch(`https://www.${parsedBase.hostname}/`, { redirect: 'manual' })
      const location = response.headers.get('location') || ''
      if (![301, 308].includes(response.status) || !location.startsWith(`${baseUrl}/`)) {
        throw new Error(`www.${parsedBase.hostname} returned HTTP ${response.status} instead of 301 to ${baseUrl}/`)
      }
      return `${response.status} -> ${location}`
    })
    if (!wwwResult.ok) {
      warnings.push({ name: wwwResult.name, detail: wwwResult.detail })
    }
  }

  const scheduleWarning = checkUpcomingScheduleWarning()
  if (scheduleWarning) warnings.push(scheduleWarning)

  return {
    url: baseUrl,
    checkedAt: new Date().toISOString(),
    ok: checks.every((c) => c.ok),
    checks,
    failures: checks.filter((c) => !c.ok),
    warnings,
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  let report = await runSuite(args.url)
  let attempt = 1

  while (!report.ok && attempt <= args.retries) {
    console.log(
      `[monitor] Attempt ${attempt} had ${report.failures.length} failure(s); retrying in ${args.retryDelay}s to rule out transient blips...`,
    )
    if (args.retryDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, args.retryDelay * 1000))
    }
    attempt += 1
    report = await runSuite(args.url)
  }

  report.attempts = attempt

  for (const check of report.checks) {
    const icon = check.ok ? 'PASS' : 'FAIL'
    console.log(`[${icon}] ${check.name} — ${check.detail} (${check.durationMs}ms)`)
  }
  for (const warning of report.warnings) {
    console.log(`[WARN] ${warning.name} — ${warning.detail}`)
  }

  if (args.reportFile) {
    writeFileSync(args.reportFile, JSON.stringify(report, null, 2) + '\n')
  }

  if (!report.ok) {
    console.error(`[monitor] FAILED after ${attempt} attempt(s): ${report.failures.length} check(s) failed.`)
    process.exit(1)
  }

  console.log(`[monitor] ALL ${report.checks.length} CHECKS PASSED.`)
}

main().catch((error) => {
  console.error('[monitor] Unexpected error:', error)
  process.exit(1)
})
