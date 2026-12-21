import {
  canonicalOAuthBase,
  renderCallbackPage,
  timingSafeEqualStrings,
  OAUTH_STATE_COOKIE,
} from '../utils/oauth-html'
import { getRuntimeEnv } from '../utils/runtime-env'

export default defineEventHandler(async (event) => {
  const clientId = getRuntimeEnv(event, 'GITHUB_CLIENT_ID')
  const clientSecret = getRuntimeEnv(event, 'GITHUB_CLIENT_SECRET')
  if (!clientId || !clientSecret) {
    throw createError({ statusCode: 500, message: 'GitHub OAuth is not configured' })
  }

  const url = getRequestURL(event)
  const { code, state, error: oauthError, error_description: oauthErrorDescription } = getQuery(event)

  const expectedState = getCookie(event, OAUTH_STATE_COOKIE)
  deleteCookie(event, OAUTH_STATE_COOKIE, {
    httpOnly: true,
    secure: url.protocol === 'https:',
    sameSite: 'lax',
    path: '/api/callback',
  })

  if (typeof oauthError === 'string' && oauthError) {
    const description =
      typeof oauthErrorDescription === 'string' && oauthErrorDescription
        ? oauthErrorDescription
        : oauthError === 'redirect_uri_mismatch'
          ? 'The GitHub OAuth App callback URL does not match this site.'
          : 'GitHub did not complete authorization.'
    setResponseStatus(event, 400)
    const { html, headers } = renderCallbackPage('error', {
      error: oauthError,
      error_description: description,
    })
    for (const [key, value] of Object.entries(headers)) {
      setResponseHeader(event, key, value)
    }
    return html
  }

  if (!code || typeof code !== 'string') {
    throw createError({ statusCode: 400, message: 'Missing OAuth code' })
  }

  if (
    !expectedState ||
    typeof state !== 'string' ||
    !timingSafeEqualStrings(state, expectedState)
  ) {
    throw createError({
      statusCode: 400,
      message: 'Sign-in could not be verified. Close this window and try again from the editor.',
    })
  }

  const oauthBase = canonicalOAuthBase(url, getRuntimeEnv(event, 'CMS_OAUTH_BASE_URL'))
  const redirectUri = `${oauthBase}/api/callback`

  let result: {
    error?: string
    error_description?: string
    access_token?: string
  }

  try {
    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'bingethinkers-decap-oauth',
        accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    })

    if (!response.ok) {
      result = {
        error: 'oauth_exchange_failed',
        error_description: 'GitHub token exchange failed.',
      }
    } else {
      result = (await response.json()) as typeof result
    }
  } catch {
    result = {
      error: 'oauth_exchange_failed',
      error_description: 'Could not reach GitHub to finish sign-in.',
    }
  }

  if (result.error || !result.access_token) {
    setResponseStatus(event, 401)
    const { html, headers } = renderCallbackPage('error', {
      error: result.error || 'no_token',
      error_description: result.error_description || 'GitHub did not return an access token.',
    })
    for (const [key, value] of Object.entries(headers)) {
      setResponseHeader(event, key, value)
    }
    return html
  }

  const { html, headers } = renderCallbackPage('success', {
    token: result.access_token,
    provider: 'github',
  })
  for (const [key, value] of Object.entries(headers)) {
    setResponseHeader(event, key, value)
  }
  return html
})
