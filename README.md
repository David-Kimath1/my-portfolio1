# David Kimathi Mubichi — IT Support & Web Development

The root site is V2, the current employer-facing portfolio. The previously deployed version is preserved at `/v1/`.

## Preview locally

This is a static HTML, CSS, and JavaScript site; no build step or package installation is required.

```sh
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) for V2 or [http://localhost:8000/v1/](http://localhost:8000/v1/) for V1.

The PWA service worker is available on localhost and on the deployed HTTPS site. On Android, open the deployed portfolio in Chrome and choose **Install app** or **Add to Home screen** from the browser menu.

## Features

- Responsive single-page layout with accessible mobile navigation.
- Sections for profile, experience, technical skills, services, projects, and contact.
- Downloadable CV at `assets/David_Kimathi_CV.pdf`.
- Installable Android PWA with matching DKM app icons and an offline-cached site shell.
- Contact form with client-side validation, a three-second minimum centered submission loader, success feedback that fades after four seconds, and a five-second page-load indicator.
- Google Apps Script integration for contact submissions and visitor analytics.
- Reduced-motion support, keyboard focus styling, and non-JavaScript content visibility.

## Contact form integration

The contact form posts to the same-origin Vercel Function at `/api/contact`. Visitor events post to `/api/analytics`; both functions validate requests and forward them to the existing Apps Script web app with a server-only token. The Apps Script deployment must remain accessible to anyone so Vercel can call it, but it no longer returns data from GET requests and requires the token for all POST actions.

The private analytics API is `POST /api/admin/analytics`. It requires HTTP Basic authentication and forwards reads to Apps Script using server-only environment variables. A dashboard UI is not included yet.

Before deploying, configure these Vercel environment variables for Production (and Preview if needed):

- `APPS_SCRIPT_URL` — the existing Apps Script `/exec` URL.
- `ANALYTICS_ADMIN_TOKEN` — a random secret of at least 32 characters, shared with Apps Script Script Properties.
- `ANALYTICS_DASHBOARD_USER` — the username for private analytics access.
- `ANALYTICS_DASHBOARD_PASSWORD` — a password of at least 16 characters.

Do not put these secrets in frontend code or commit them. In the Apps Script project, add the same token as the `ANALYTICS_ADMIN_TOKEN` Script Property. Then copy [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project, retaining its spreadsheet IDs and other Script Properties. Run `authorizeEmailSending` once if email authorization is needed. Publish the Vercel update first, then immediately edit the existing Apps Script deployment to publish the updated source. Keep its current deployment URL, execute as the owner, and leave access set to anyone; the source now enforces authorization for every POST action and returns no private data from GET.

To generate a token locally, run `openssl rand -hex 32` in a terminal and paste the result directly into Vercel Environment Variables and Apps Script Script Properties. Do not send it in chat.

The Apps Script handler saves each valid message before attempting either email. It sends a styled notification to the portfolio owner with the sender's details and message, and separately attempts a brief plain-text confirmation to the sender. The response distinguishes whether each `MailApp.sendEmail` call was accepted by Apps Script; this does not verify final inbox delivery or control Gmail's spam filtering. Check Apps Script → Executions for failures and check spam folders when testing.

The browser disables repeat submits while a request is in flight and reports save/notification/confirmation status from the API response. Run the Vercel Function locally with `vercel dev`; a static file server alone cannot run `/api/contact`.

## Visitor analytics

The browser sends page views, new-session and unique-visitor events, time spent, section views, and outbound-link clicks to the same-origin Vercel collector. The collector accepts only those event types, validates fields, removes outbound URL query strings, and forwards events with the server-only token. The browser stores a random visitor ID and session timestamp in local storage. Event details include coarse device and browser categories, language, referrer origin, and page path; raw user-agent strings and exact screen dimensions are not sent.

Apps Script stores the analytics events and daily aggregates in its spreadsheet. Reads are available only through the authenticated Vercel admin API. The API uses HTTP Basic authentication; keep its credentials in Vercel environment variables.

## Project structure

- `index.html` — page content, metadata, navigation, and contact form.
- `style.css` — responsive design and reduced-motion styles.
- `script.js` — navigation, reveal effects, form behavior, and analytics events.
- `v1/` — preserved HTML, CSS, and JavaScript from the previously deployed site.
- `manifest.webmanifest`, `sw.js`, and `icons/` — PWA metadata, offline app shell, and Android icons.
- `favicon.svg` — browser tab icon using the DKM brand mark.
- `assets/David_Kimathi_CV.pdf` — downloadable CV.
- `images/` — profile and existing media assets.
- `backup/original/` — preserved original files.
