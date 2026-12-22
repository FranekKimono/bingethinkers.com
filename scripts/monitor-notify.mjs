/**
 * State-transition notification and GitHub Issue tracker for site monitoring.
 * Alerts once on OK -> DOWN, once on auto-rollback recovery, and once on DOWN -> RECOVERED.
 *
 * Usage:
 *   node scripts/monitor-notify.mjs \
 *     --initial-report=/tmp/initial.json \
 *     [--rollback-result=/tmp/rollback.json] \
 *     [--post-rollback-report=/tmp/post.json] \
 *     [--dry-run-alert]
 */
import { existsSync, readFileSync } from 'node:fs'

const OUTAGE_LABEL = 'site-monitor'
const ROLLBACK_LABEL = 'site-monitor-rollback'

function parseArgs(argv) {
  const args = {
    initialReport: '',
    rollbackResult: '',
    postRollbackReport: '',
    dryRunAlert: false,
  }
  for (const arg of argv) {
    if (arg === '--dry-run-alert') args.dryRunAlert = true
    else if (arg.startsWith('--initial-report=')) args.initialReport = arg.slice('--initial-report='.length)
    else if (arg.startsWith('--rollback-result=')) args.rollbackResult = arg.slice('--rollback-result='.length)
    else if (arg.startsWith('--post-rollback-report=')) {
      args.postRollbackReport = arg.slice('--post-rollback-report='.length)
    }
  }
  return args
}

function readJson(path) {
  if (!path || !existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

function formatChecksMarkdown(report) {
  const lines = []
  for (const c of report.checks || []) {
    lines.push(`- ${c.ok ? '✅' : '❌'} **${c.name}**: ${c.detail} (${c.durationMs}ms)`)
  }
  if (report.warnings?.length) {
    lines.push('', '### Advisories')
    for (const w of report.warnings) {
      lines.push(`- ⚠️ **${w.name}**: ${w.detail}`)
    }
  }
  return lines.join('\n')
}

function formatChecksText(report) {
  const lines = []
  for (const c of report.checks || []) {
    lines.push(`[${c.ok ? 'PASS' : 'FAIL'}] ${c.name}: ${c.detail}`)
  }
  if (report.warnings?.length) {
    lines.push('', 'Advisories:')
    for (const w of report.warnings) {
      lines.push(`[WARN] ${w.name}: ${w.detail}`)
    }
  }
  return lines.join('\n')
}

async function ghApi(path, method = 'GET', body) {
  const token = process.env.GITHUB_TOKEN
  const repo = process.env.GITHUB_REPOSITORY
  if (!token || !repo) return null
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`GitHub API ${method} ${path} failed (${res.status}): ${text.slice(0, 200)}`)
  }
  return res.status === 204 ? null : res.json()
}

async function ensureLabel(name, color, description) {
  try {
    await ghApi('/labels', 'POST', { name, color, description })
  } catch {
    /* label already exists or no permission */
  }
}

async function findOpenIssue(label) {
  const issues = await ghApi(`/issues?state=open&labels=${encodeURIComponent(label)}&per_page=5`)
  return Array.isArray(issues) && issues.length ? issues[0] : null
}

async function sendEmail(subject, text) {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  const to = (process.env.ALERT_EMAIL || 'info@bingethinkers.com').trim()
  if (!apiKey) {
    console.log('[notify] RESEND_API_KEY not set in GitHub Secrets; skipping email notification.')
    return false
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Binge Thinkers Monitor <contact@bingethinkers.com>',
      to,
      subject,
      text,
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    console.error(`[notify] Resend email failed (${res.status}): ${body.slice(0, 200)}`)
    return false
  }
  console.log(`[notify] Sent alert email to ${to}: "${subject}"`)
  return true
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const initial = readJson(args.initialReport)
  const rollback = readJson(args.rollbackResult)
  const postRollback = readJson(args.postRollbackReport)

  if (!initial) {
    throw new Error('Missing initial monitor report.')
  }

  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : ''

  if (args.dryRunAlert) {
    await sendEmail(
      '[Test] Binge Thinkers site monitor alert delivery',
      [
        `This is a manual test alert from the bingethinkers.com GitHub Actions monitor.`,
        `Current status: ${initial.ok ? 'ALL CHECKS PASSED' : 'FAILURES DETECTED'}`,
        runUrl ? `Workflow run: ${runUrl}` : '',
        '',
        formatChecksText(initial),
      ]
        .filter(Boolean)
        .join('\n'),
    )
    return
  }

  const openOutage = await findOpenIssue(OUTAGE_LABEL).catch((e) => {
    console.error('[notify] Could not inspect GitHub issues:', e.message)
    return null
  })

  // Case 1: Initial checks all passed -> close any active outage issue & send recovery email.
  if (initial.ok) {
    if (openOutage) {
      await ghApi(`/issues/${openOutage.number}/comments`, 'POST', {
        body: [
          `✅ **Site recovered** at \`${initial.checkedAt}\`.`,
          runUrl ? `\nWorkflow run: ${runUrl}` : '',
          '',
          formatChecksMarkdown(initial),
        ].join('\n'),
      })
      await ghApi(`/issues/${openOutage.number}`, 'PATCH', { state: 'closed' })
      await sendEmail(
        '[Recovered] bingethinkers.com is back up',
        [
          `bingethinkers.com passed all health checks at ${initial.checkedAt}.`,
          `Closed incident issue #${openOutage.number}.`,
          runUrl ? `Workflow run: ${runUrl}` : '',
          '',
          formatChecksText(initial),
        ]
          .filter(Boolean)
          .join('\n'),
      )
    } else {
      console.log('[notify] Site healthy and no active incident; nothing to notify.')
    }
    return
  }

  // Case 2: Initial checks failed, Cloudflare rollback ran, and post-rollback checks PASSED!
  if (rollback?.rolledBack && postRollback?.ok) {
    await ensureLabel(ROLLBACK_LABEL, 'd97706', 'Automatic Cloudflare Pages rollback record')
    const title = `[Site Monitor] Auto-rolled back deployment (${rollback.fromDeployment?.commit || 'unknown'} -> ${rollback.toDeployment?.commit || 'unknown'})`
    const body = [
      `⚠️ **bingethinkers.com failed health checks and was automatically rolled back.**`,
      '',
      `- **Failed deployment:** \`${rollback.fromDeployment?.id}\` (commit \`${rollback.fromDeployment?.commit}\`)`,
      `- **Restored deployment:** \`${rollback.toDeployment?.id}\` (commit \`${rollback.toDeployment?.commit}\`)`,
      `- **Status now:** ✅ All checks passing after rollback`,
      runUrl ? `- **Workflow run:** ${runUrl}` : '',
      '',
      '### Initial failing checks',
      formatChecksMarkdown(initial),
      '',
      '### Next step',
      'Inspect the rolled-back commit before pushing a fix to `master`.',
    ]
      .filter(Boolean)
      .join('\n')

    const issue = await ghApi('/issues', 'POST', {
      title,
      body,
      labels: [ROLLBACK_LABEL],
    }).catch(() => null)

    if (openOutage) {
      await ghApi(`/issues/${openOutage.number}/comments`, 'POST', {
        body: `✅ Auto-rollback restored service. See ${issue ? `#${issue.number}` : 'workflow logs'}.`,
      })
      await ghApi(`/issues/${openOutage.number}`, 'PATCH', { state: 'closed' })
    }

    await sendEmail(
      '[Auto-Fixed] bingethinkers.com rolled back and recovered',
      [
        `bingethinkers.com failed health checks and was automatically rolled back to a previous healthy deployment.`,
        rollback.message,
        `Post-rollback verification: ALL CHECKS PASSED.`,
        issue ? `GitHub Issue: ${issue.html_url}` : '',
        runUrl ? `Workflow run: ${runUrl}` : '',
        '',
        'Initial failing checks:',
        formatChecksText(initial),
      ]
        .filter(Boolean)
        .join('\n'),
    )
    return
  }

  // Case 3: Site is STILL down (rollback skipped, unavailable, failed, or did not fix it).
  const latestReport = postRollback || initial
  const failedNames = latestReport.failures.map((f) => f.name).join(', ')
  const rollbackNote = rollback
    ? `Automatic rollback status: ${rollback.status} — ${rollback.message}`
    : 'Automatic rollback did not run.'

  if (openOutage) {
    console.log(
      `[notify] Outage issue #${openOutage.number} is already open; suppressing duplicate email alert.`,
    )
    if (!openOutage.body?.includes(failedNames)) {
      await ghApi(`/issues/${openOutage.number}/comments`, 'POST', {
        body: [
          `Still failing at \`${latestReport.checkedAt}\` (${failedNames}).`,
          rollbackNote,
          runUrl ? `Workflow run: ${runUrl}` : '',
          '',
          formatChecksMarkdown(latestReport),
        ]
          .filter(Boolean)
          .join('\n'),
      }).catch(() => null)
    }
    return
  }

  await ensureLabel(OUTAGE_LABEL, 'dc2626', 'Active site outage detected by monitor')
  const issue = await ghApi('/issues', 'POST', {
    title: `[Site Monitor] bingethinkers.com failing: ${failedNames}`,
    labels: [OUTAGE_LABEL],
    body: [
      `🚨 **bingethinkers.com failed synthetic health checks** at \`${latestReport.checkedAt}\`.`,
      '',
      `**Auto-remediation:** ${rollbackNote}`,
      runUrl ? `**Workflow run:** ${runUrl}` : '',
      '',
      '### Check Results',
      formatChecksMarkdown(latestReport),
      '',
      '_This issue stays open while the outage persists so you do not get repeat alert emails. It will auto-close once checks pass._',
    ]
      .filter(Boolean)
      .join('\n'),
  }).catch((e) => {
    console.error('[notify] Failed to open GitHub issue:', e.message)
    return null
  })

  await sendEmail(
    `[ALERT] bingethinkers.com down: ${failedNames}`,
    [
      `bingethinkers.com failed health checks at ${latestReport.checkedAt}.`,
      '',
      rollbackNote,
      issue ? `GitHub Issue: ${issue.html_url}` : '',
      runUrl ? `Workflow run: ${runUrl}` : '',
      '',
      formatChecksText(latestReport),
    ]
      .filter(Boolean)
      .join('\n'),
  )
}

main().catch((error) => {
  console.error('[notify] Error:', error)
  process.exit(1)
})
