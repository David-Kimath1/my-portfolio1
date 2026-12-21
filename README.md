My portfolio showcasing my skills and services

## Secure analytics and contact API

The public portfolio submits contact forms to `/api/contact` and analytics events to `/api/analytics`. These Vercel functions validate requests and forward them to the Google Apps Script web app using a server-only token. The Apps Script deployment must remain accessible to anyone so Vercel can call it, but its source requires the token for all POST actions and returns no private data from GET requests.

The portfolio's private analytics API is `POST /api/admin/analytics`. The separate dashboard uses passkeys with a recovery-password fallback and signed, HTTP-only sessions.

Before deploying, configure these Vercel environment variables for Production (and Preview if needed):

- `APPS_SCRIPT_URL` — the existing Apps Script `/exec` URL.
- `ANALYTICS_ADMIN_TOKEN` — a random secret of at least 32 characters, also stored in Apps Script Script Properties.
- `ANALYTICS_DASHBOARD_USER` — the private analytics username. Do not include a colon.
- `ANALYTICS_DASHBOARD_PASSWORD` — a unique password of at least 16 characters.

Do not put secrets in frontend code or commit them. To generate a token locally, run `openssl rand -hex 32` in a terminal; do not send it in chat.

Add the same token in Apps Script under **Project Settings → Script Properties** with the name `ANALYTICS_ADMIN_TOKEN`. Copy [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project and retain its spreadsheet IDs and other Script Properties. For later tracking or authentication changes, publish the updated Apps Script source before deploying Vercel code that calls its new actions. Keep the existing URL, execute as the owner, and leave access set to anyone; the source enforces authorization. Run `authorizeEmailSending` only if email authorization is needed.

## Separate analytics dashboard

The private dashboard lives in `analytics-dashboard/` and is a separate Vercel project using the same GitHub repository. Set its **Root Directory** to `analytics-dashboard`; the project's build configuration bundles the passkey browser library and includes the API functions.

Configure these Production environment variables in the dashboard project:

- `APPS_SCRIPT_URL` and `ANALYTICS_ADMIN_TOKEN` — copy the current values from the portfolio Vercel project.
- `ANALYTICS_DASHBOARD_USER` and `ANALYTICS_DASHBOARD_PASSWORD` — recovery credentials. The username must not contain a colon; use a unique password of at least 16 characters.
- `ANALYTICS_SESSION_SECRET` — a random secret of at least 32 characters. Generate one locally with `openssl rand -hex 32`.
- `WEBAUTHN_RP_ID` — the dashboard's production hostname only, without `https://` or a path.
- `WEBAUTHN_ORIGIN` — the exact production origin, including `https://` and no trailing path.

For the current production URL, use `my-portfolio1-analytics-dashboard.vercel.app` as `WEBAUTHN_RP_ID` and `https://my-portfolio1-analytics-dashboard.vercel.app` as `WEBAUTHN_ORIGIN`. If the production domain changes, update both values and redeploy.

### How it works

The portfolio records page views, sessions, referrers, devices, browsers, section visits, outbound-link clicks, CV clicks, and successfully saved contact submissions. The browser sends these events to the portfolio's `/api/analytics` endpoint; the Vercel function validates them and uses the private token to write them to the Apps Script analytics spreadsheet. Contact contents and email addresses are not included in analytics events.

The dashboard asks for the portfolio URL only as a report label; it does not scrape the site. Its API accepts analytics reads only with a valid signed session. Passkey challenges and credential public keys are stored in Apps Script Script Properties through the private token; biometric data never leaves the device. Recovery sign-in is limited to five failed attempts per 15 minutes. Sessions expire after eight hours. The dashboard offers 7-, 30-, and 90-day reports, CSV download, and **Save as PDF** through the browser print dialog. CV-click and contact-conversion counts begin when the tracking update is live; older records are not backfilled.

### Install the portfolio and dashboard

Both sites are installable progressive web apps and adapt their layouts for phones and tablets. The portfolio keeps its DKM icon; Analytics has a separate chart icon. On Android/Chrome, open each HTTPS site and choose **Install app** or **Add to Home screen** from the browser menu. On iPhone/iPad, open each site in Safari, tap **Share**, then **Add to Home Screen**. The portfolio can open its cached app shell offline; contact submissions and live external content still need a connection. The analytics dashboard can open its cached interface offline, but signing in and loading reports require a connection.

To start analytics history over, update the existing Apps Script project from [`apps-script/Code.gs`](./apps-script/Code.gs), save, select `resetAnalyticsData` in the function list, and click **Run**. Confirm the execution log reports the number of cleared rows. This permanently clears data rows from only the `Analytics` and `Daily` sheets, keeping their headers, contact messages, passkeys, and script settings. Redeploy a new web app version afterward so analytics tracking uses the updated script.

### Sign in with a passkey

Open the dashboard's Vercel URL, enter the portfolio's HTTPS URL as the report label, then choose **Sign in with passkey**. Your device may ask for a fingerprint, face recognition, or screen-lock PIN. The biometric check happens locally; the site receives only a cryptographic proof. After signing in, use **Add passkey on this device** to register the device. You can add or remove passkeys under **Manage passkeys**.

If a device has no registered passkey, use **Use recovery password**. The dashboard never lets an unregistered device in without authentication. If you forget the recovery login, replace `ANALYTICS_DASHBOARD_USER` and `ANALYTICS_DASHBOARD_PASSWORD` in **Vercel → analytics dashboard project → Settings → Environment Variables**, then redeploy. Sign in with recovery and register a new passkey. These variables are separate from the portfolio project's environment; never share credentials in chat.
