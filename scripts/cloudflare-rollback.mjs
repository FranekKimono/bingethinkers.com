/**
 * Deterministic, safe Cloudflare Pages rollback helper.
 * Rolls back to the most recent previous successful production deployment
 * when a live monitor check fails. Never pushes code or loops rollbacks.
 *
 * Usage:
 *   node scripts/cloudflare-rollback.mjs [--result-file=rollback.json] [--skip-reason=...]
 */
import { writeFileSync } from 'node:fs'

function parseArgs(argv) {
  const args = { resultFile: '', skipReason: '' }
  for (const arg of argv) {
    if (arg.startsWith('--result-file=')) args.resultFile = arg.slice('--result-file='.length)
    if (arg.startsWith('--skip-reason=')) args.skipReason = arg.slice('--skip-reason='.length)
  }
  return args
}

function saveResult(path, payload) {
  console.log(`[rollback] ${payload.status}: ${payload.message}`)
  if (path) writeFileSync(path, JSON.stringify(payload, null, 2) + '\n')
}

async function cfApi(path, token, method = 'GET') {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.success) {
    const detail = json?.errors?.map((e) => e.message).join('; ') || `HTTP ${res.status}`
    throw new Error(`Cloudflare API error: ${detail}`)
  }
  return json.result
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim()
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
  const project = (process.env.CLOUDFLARE_PROJECT_NAME || 'bingethinkers-com').trim()

  if (args.skipReason) {
    saveResult(args.resultFile, {
      status: 'skipped',
      rolledBack: false,
      message: args.skipReason,
    })
    return
  }

  if (!token || !accountId) {
    saveResult(args.resultFile, {
      status: 'not_configured',
      rolledBack: false,
      message:
        'CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID is not set in GitHub Secrets; skipped automatic rollback.',
    })
    return
  }

  try {
    const deployments = await cfApi(
      `/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(project)}/deployments?env=production&per_page=10`,
      token,
    )

    const prodDeployments = (deployments || []).filter(
      (d) => d.environment === 'production' && d.latest_stage?.status === 'success',
    )

    if (prodDeployments.length < 2) {
      saveResult(args.resultFile, {
        status: 'no_target',
        rolledBack: false,
        message: 'Fewer than two successful production deployments found; nothing safe to roll back to.',
      })
      return
    }

    const current = prodDeployments[0]
    const previous = prodDeployments.find(
      (d) =>
        d.id !== current.id &&
        d.deployment_trigger?.metadata?.commit_hash !==
          current.deployment_trigger?.metadata?.commit_hash,
    ) || prodDeployments[1]

    await cfApi(
      `/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(project)}/deployments/${encodeURIComponent(previous.id)}/rollback`,
      token,
      'POST',
    )

    saveResult(args.resultFile, {
      status: 'rolled_back',
      rolledBack: true,
      fromDeployment: {
        id: current.id,
        commit: current.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) || 'unknown',
        createdOn: current.created_on,
      },
      toDeployment: {
        id: previous.id,
        commit: previous.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) || 'unknown',
        createdOn: previous.created_on,
      },
      message: `Rolled back production from deployment ${current.id} (${current.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) || 'unknown'}) to ${previous.id} (${previous.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) || 'unknown'}).`,
    })
  } catch (error) {
    saveResult(args.resultFile, {
      status: 'error',
      rolledBack: false,
      message: error instanceof Error ? error.message : String(error),
    })
  }
}

main()
