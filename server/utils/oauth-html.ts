/** JSON that is safe to embed inside an inline <script>. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function createNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * Resolves the canonical origin used for OAuth cookies and redirect_uri.
 * Normalizes alternate production hosts (www. and bare pages.dev) to the
 * primary domain unless CMS_OAUTH_BASE_URL explicitly overrides it.
 */
export function canonicalOAuthBase(requestUrl: URL, configuredBase?: string): string {
  const configured = configuredBase?.trim()
  if (configured) {
    try {
      const parsed = new URL(configured)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin
      }
    } catch {
      /* ignore invalid override and fall back to request origin */
    }
  }

  if (
    requestUrl.hostname === 'www.bingethinkers.com' ||
    requestUrl.hostname === 'bingethinkers-com.pages.dev'
  ) {
    return 'https://bingethinkers.com'
  }

  return requestUrl.origin
}

/** Constant-time string comparison for CSRF state tokens. */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  if (aBytes.length !== bBytes.length) return false
  let diff = 0
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i]
  }
  return diff === 0
}

export function oauthHtmlHeaders(nonce: string): Record<string, string> {
  return {
    'content-type': 'text/html;charset=UTF-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Embedder-Policy': 'unsafe-none',
    'Content-Security-Policy':
      `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
  }
}

export function renderAuthRedirect(githubUrl: string): { html: string; headers: Record<string, string> } {
  const nonce = createNonce()
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex" />
  <title>Redirecting to GitHub…</title>
</head>
<body>
  <p>Redirecting to GitHub…</p>
  <script nonce="${nonce}">location.replace(${scriptJson(githubUrl)});</script>
</body>
</html>`
  return { html, headers: oauthHtmlHeaders(nonce) }
}

/**
 * Hands the OAuth result to the admin tab that opened this popup. The token is
 * only ever sent to this page's own origin: a popup opened by any other site
 * gets no reply, so it cannot collect an editor's GitHub token.
 */
export function renderCallbackPage(
  status: 'success' | 'error',
  content: unknown,
): { html: string; headers: Record<string, string> } {
  const nonce = createNonce()
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex" />
  <title>Authorizing…</title>
</head>
<body>
  <p id="status">Authorizing…</p>
  <script nonce="${nonce}">
(function () {
  var status = ${scriptJson(status)};
  var content = ${scriptJson(content)};
  var authMessage = 'authorization:github:' + status + ':' + JSON.stringify(content);
  var OAUTH_KEY = 'decap-oauth-pending';
  var origin = location.origin;
  var statusEl = document.getElementById('status');

  function showResult() {
    if (status === 'error') {
      var detail = (content && (content.error_description || content.error)) || 'Sign-in did not complete.';
      statusEl.textContent = 'Sign-in failed: ' + detail + ' Close this window and try again from the editor.';
    } else {
      statusEl.textContent = 'Authorization finished. Close this window and return to the admin tab.';
    }
  }

  function storeForAdmin() {
    if (status === 'success') {
      try {
        localStorage.setItem(
          OAUTH_KEY,
          JSON.stringify({ status: status, content: content, expiresAt: Date.now() + 120000 })
        );
      } catch (e) {}
    }
    showResult();
    if (status === 'success') {
      setTimeout(function () { window.close(); }, 300);
    }
  }

  function receiveMessage(event) {
    if (!window.opener || event.source !== window.opener || event.origin !== origin) return;
    try {
      window.opener.postMessage(authMessage, origin);
      window.removeEventListener('message', receiveMessage, false);
      if (status === 'success') {
        setTimeout(function () { window.close(); }, 200);
      } else {
        showResult();
      }
    } catch (e) {
      storeForAdmin();
    }
  }

  window.addEventListener('message', receiveMessage, false);

  if (window.opener) {
    try {
      window.opener.postMessage('authorizing:github', origin);
      if (status === 'error') showResult();
    } catch (e) {
      storeForAdmin();
    }
  } else {
    storeForAdmin();
  }
})();
  </script>
</body>
</html>`
  return { html, headers: oauthHtmlHeaders(nonce) }
}

export const OAUTH_STATE_COOKIE = 'bt_oauth_state'
