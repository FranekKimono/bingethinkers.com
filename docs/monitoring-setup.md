# Site Monitoring & Auto-Recovery

`.github/workflows/site-monitor.yml` runs every 30 minutes (and after every push to `master`) to verify that `bingethinkers.com` and its Cloudflare Worker endpoints are healthy.

## What it checks (`scripts/monitor.mjs`)

- All public pages (`/`, `/contact/`, `/our-story/`, `/testimonials/`, `/faq/`, `/privacy/`) return HTTP `200` with expected content.
- Security headers on `/` (`Strict-Transport-Security`, `X-Content-Type-Options`, `Content-Security-Policy`) and `/admin/` (`X-Frame-Options: DENY`, `X-Robots-Tag: noindex`, admin CSP).
- `/admin/editor-config.json` points to `FranekKimono/bingethinkers.com` and `https://bingethinkers.com`.
- `/api/auth` returns `200`, sets an `HttpOnly` `bt_oauth_state` cookie, includes a CSP nonce, and redirects to GitHub with `redirect_uri=https://bingethinkers.com/api/callback`.
- `/api/contact` accepts a non-destructive honeypot POST (`200`, no email sent) and rejects cross-origin POSTs (`403`).
- `/api/health` returns `200 { ok: true }` confirming required runtime secrets are bound.
- `http://bingethinkers.com/` redirects (`301`/`308`) to `https://bingethinkers.com/`, and the TLS certificate is valid with at least 14 days remaining.
- Non-blocking advisories: `www.bingethinkers.com` redirect status and upcoming schedule freshness in `data/events.json`.

You can run the checks locally anytime:

```bash
npm run monitor -- --quick
```

## How auto-recovery & alerting work

1. **Transient blip guard:** If any check fails, the monitor waits 60 seconds and retries once before taking action.
2. **Safe auto-rollback (optional):** If `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, the workflow rolls Cloudflare Pages back to the most recent previous successful production deployment, waits 15 seconds, and re-runs all checks.
   - If rollback fixes the site, it opens a `site-monitor-rollback` GitHub Issue naming the broken commit and emails you that the site auto-recovered.
   - It never pushes code automatically and never loops rollbacks while an outage issue is already open.
3. **Deduplicated alerts:** If the site cannot be auto-recovered, it opens a single `site-monitor` GitHub Issue and sends one alert email via Resend. While that issue remains open, repeat runs will not spam your inbox. Once checks pass again, the issue auto-closes and sends a recovery email.

## GitHub Secrets setup

Go to **GitHub → `FranekKimono/bingethinkers.com` → Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Required? | Purpose |
|---|---|---|
| `RESEND_API_KEY` | Recommended | Sends alert & recovery emails via Resend (reuse your existing key) |
| `ALERT_EMAIL` | Optional | Recipient email (defaults to `info@bingethinkers.com`) |
| `CLOUDFLARE_API_TOKEN` | Optional | Enables automatic Cloudflare Pages rollback (create a Custom Token in Cloudflare with **only** `Account → Cloudflare Pages → Edit` permission) |
| `CLOUDFLARE_ACCOUNT_ID` | Optional | Your Cloudflare Account ID (shown in Cloudflare Dashboard → Workers & Pages right sidebar) |

## Testing alerts manually

1. Go to **GitHub → Actions → Site Monitor & Auto-Recovery → Run workflow**.
2. Check **"Send a test alert email via Resend even if all checks pass"**.
3. Click **Run workflow**.
