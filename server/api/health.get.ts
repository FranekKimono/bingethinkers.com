import { getRuntimeEnv } from '../utils/runtime-env'

/**
 * Lightweight Worker readiness probe for synthetic monitoring.
 * Confirms required runtime secrets are bound without ever exposing their names or values.
 */
export default defineEventHandler((event) => {
  const ready = Boolean(
    getRuntimeEnv(event, 'GITHUB_CLIENT_ID') &&
    getRuntimeEnv(event, 'GITHUB_CLIENT_SECRET') &&
    getRuntimeEnv(event, 'RESEND_API_KEY'),
  )

  if (!ready) {
    setResponseStatus(event, 503)
    return { ok: false }
  }

  return { ok: true }
})
