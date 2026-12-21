My portfolio showcasing my skills and services

## Secure analytics and contact API

The public portfolio submits contact forms to `/api/contact` and analytics events to `/api/analytics`. These Vercel functions validate requests and forward them to the Google Apps Script web app using a server-only token. The Apps Script deployment must remain accessible to anyone so Vercel can call it, but its source requires the token for all POST actions and returns no private data from GET requests.

The portfolio's private analytics API is `POST /api/admin/analytics`. The separate dashboard publicly displays aggregate analytics and does not expose contact messages or personal contact details.

Before deploying, configure these Vercel environment variables for Production (and Preview if needed):

- `APPS_SCRIPT_URL` — the existing Apps Script `/exec` URL.
- `ANALYTICS_ADMIN_TOKEN` — a random secret of at least 32 characters, also stored in Apps Script Script Properties.
- `ANALYTICS_DASHBOARD_USER` — the private analytics username. Do not include a colon.
- `ANALYTICS_DASHBOARD_PASSWORD` — a unique password of at least 16 characters.

Do not put secrets in frontend code or commit them. To generate a token locally, run `openssl rand -hex 32` in a terminal; do not send it in chat.

Add the same token in Apps Script under **Project Settings → Script Properties** with the name `ANALYTICS_ADMIN_TOKEN`. Copy [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project and retain its spreadsheet IDs and other Script Properties. For later tracking or authentication changes, publish the updated Apps Script source before deploying Vercel code that calls its new actions. Keep the existing URL, execute as the owner, and leave access set to anyone; the source enforces authorization. Run `authorizeEmailSending` only if email authorization is needed.

## Separate analytics dashboard

The public aggregate dashboard lives in `analytics-dashboard/` and is a separate Vercel project using the same GitHub repository. Set its **Root Directory** to `analytics-dashboard`; its build bundles the dashboard assets and includes the API functions.

Configure these Production environment variables in the dashboard project:

- `APPS_SCRIPT_URL` and `ANALYTICS_ADMIN_TOKEN` — copy the current values from the portfolio Vercel project.
- `ANALYTICS_DASHBOARD_ORIGIN` — the dashboard's exact production origin, including `https://` and no trailing path.
- `ANALYTICS_CLEAR_PASSWORD` — a private clear-only password of at least 24 characters. The dashboard checks it server-side; do not share it or commit it.

For the current production URL, use `https://my-portfolio1-analytics-dashboard.vercel.app` as `ANALYTICS_DASHBOARD_ORIGIN`. If the production domain changes, update this value and redeploy. The API also accepts the existing `WEBAUTHN_ORIGIN` variable as a migration fallback.

### How it works

The portfolio records page views, sessions, referrers, devices, browsers, section visits, outbound-link clicks, CV clicks, and successfully saved contact submissions. The browser sends these events to the portfolio's `/api/analytics` endpoint; the Vercel function validates them and uses the private token to write them to the Apps Script analytics spreadsheet. Contact contents and email addresses are not included in analytics events.

The dashboard is paired with the portfolio directly; no URL entry or scraping is involved. It is public: anyone with its URL can view aggregate traffic reports. Its reporting API uses the server-only Apps Script token and returns analytics summaries, not contact messages or contact details. While the dashboard is open and visible, it refreshes analytics every 15 seconds; updates can take longer if event delivery or the Apps Script/Sheets request is delayed. The dashboard offers 7-, 30-, and 90-day reports, CSV download, and **Save as PDF** through the browser print dialog. CV-click and contact-conversion counts begin when the tracking update is live; older records are not backfilled.

### Install the portfolio and dashboard

Both sites are installable progressive web apps and adapt their layouts for phones and tablets. The portfolio keeps its DKM icon; Analytics has a separate chart icon. On Android/Chrome, open each HTTPS site and choose **Install app** or **Add to Home screen** from the browser menu. On iPhone/iPad, open each site in Safari, tap **Share**, then **Add to Home Screen**. The portfolio can open its cached app shell offline; contact submissions and live external content still need a connection. The analytics dashboard can open its cached interface offline, but loading reports requires a connection.

### Clear saved data

To enable the dashboard's **Clear data** dialog, copy the updated [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project and deploy a new version while keeping the existing `/exec` URL and access settings. Configure `ANALYTICS_CLEAR_PASSWORD` in the dashboard Vercel project's Production environment and redeploy. Use a unique password of at least 24 characters; keep it private.

After this one-time setup, clear data from the dashboard without opening Apps Script: choose **Clear data**, select **Analytics tracking** (Analytics and Daily rows), **Saved Portfolio Messages**, or both, enter the clear password, and confirm. Only selected data rows are cleared; sheet headers, formatting, passkeys, and script settings remain. Clearing saved messages removes spreadsheet copies only, not email copies. Five incorrect password attempts lock clearing for about 15 minutes.

### Public dashboard and live updates

Open the dashboard's Vercel URL to view the reports; no sign-in or portfolio URL entry is required. Reports refresh automatically every 15 seconds while the dashboard tab is visible and refresh immediately when you return to it. This is near-real-time rather than instantaneous because event delivery and spreadsheet updates can take time.
