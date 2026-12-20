My portfolio showcasing my skills and services

## Secure analytics and contact API

The public portfolio submits contact forms to `/api/contact` and analytics events to `/api/analytics`. These Vercel functions validate requests and forward them to the Google Apps Script web app using a server-only token. The Apps Script deployment must remain accessible to anyone so Vercel can call it, but its source requires the token for all POST actions and returns no private data from GET requests.

The private analytics API is `POST /api/admin/analytics`. It requires HTTP Basic authentication and forwards analytics reads to Apps Script. The analytics dashboard UI will be built separately.

Before deploying, configure these Vercel environment variables for Production (and Preview if needed):

- `APPS_SCRIPT_URL` — the existing Apps Script `/exec` URL.
- `ANALYTICS_ADMIN_TOKEN` — a random secret of at least 32 characters, also stored in Apps Script Script Properties.
- `ANALYTICS_DASHBOARD_USER` — the private analytics username. Do not include a colon.
- `ANALYTICS_DASHBOARD_PASSWORD` — a unique password of at least 16 characters.

Do not put secrets in frontend code or commit them. To generate a token locally, run `openssl rand -hex 32` in a terminal; do not send it in chat.

Add the same token in Apps Script under **Project Settings → Script Properties** with the name `ANALYTICS_ADMIN_TOKEN`. Copy [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project and retain its spreadsheet IDs and other Script Properties. Publish the Vercel update first, then immediately edit the existing Apps Script deployment to publish the updated source. Keep its current URL, execute as the owner, and leave access set to anyone; the source enforces authorization. Run `authorizeEmailSending` only if email authorization is needed.
