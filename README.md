My portfolio showcasing my skills and services

## Secure analytics and contact API

The public portfolio submits contact forms to `/api/contact` and analytics events to `/api/analytics`. These Vercel functions validate requests and forward them to the Google Apps Script web app using a server-only token. The Apps Script deployment must remain accessible to anyone so Vercel can call it, but its source requires the token for all POST actions and returns no private data from GET requests.

The private analytics API is `POST /api/admin/analytics`. It requires HTTP Basic authentication and forwards analytics reads to Apps Script.

Before deploying, configure these Vercel environment variables for Production (and Preview if needed):

- `APPS_SCRIPT_URL` — the existing Apps Script `/exec` URL.
- `ANALYTICS_ADMIN_TOKEN` — a random secret of at least 32 characters, also stored in Apps Script Script Properties.
- `ANALYTICS_DASHBOARD_USER` — the private analytics username. Do not include a colon.
- `ANALYTICS_DASHBOARD_PASSWORD` — a unique password of at least 16 characters.

Do not put secrets in frontend code or commit them. To generate a token locally, run `openssl rand -hex 32` in a terminal; do not send it in chat.

Add the same token in Apps Script under **Project Settings → Script Properties** with the name `ANALYTICS_ADMIN_TOKEN`. Copy [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project and retain its spreadsheet IDs and other Script Properties. For the initial security migration, publish the Vercel update first, then immediately edit the existing Apps Script deployment to publish the protected source. For later tracking changes, publish the updated Apps Script source before deploying frontend events that use the new actions. Keep the existing URL, execute as the owner, and leave access set to anyone; the source enforces authorization. Run `authorizeEmailSending` only if email authorization is needed.

## Separate analytics dashboard

The private dashboard lives in `analytics-dashboard/` and can be deployed as a second Vercel project using the same GitHub repository. Set its **Root Directory** to `analytics-dashboard`, then add the same `APPS_SCRIPT_URL`, `ANALYTICS_ADMIN_TOKEN`, `ANALYTICS_DASHBOARD_USER`, and `ANALYTICS_DASHBOARD_PASSWORD` environment variables. Its API requires the dashboard credentials and reads only aggregate analytics through Apps Script.

The dashboard asks for the portfolio URL as a report label; it does not scrape the site. Metrics come from the existing event collector and spreadsheet. The portfolio now records successful contact submissions and CV clicks without including message contents or email addresses. CSV export downloads a report; **Save as PDF** opens the browser print dialog so the report can be saved as a PDF.
