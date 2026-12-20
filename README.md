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

The contact form posts to the same-origin Vercel Function at `/api/contact`. The function forwards validated fields to the existing Google Apps Script web app, allowing the browser to receive an explicit JSON result without `no-cors`. Visitor analytics continue to post directly to the existing Apps Script URL.

Before deploying, add the existing Apps Script `/exec` URL as the `APPS_SCRIPT_URL` environment variable in the Vercel project (Production and any Preview environments). Do not include credentials in frontend code. Copy [`apps-script/Code.gs`](./apps-script/Code.gs) into the existing Apps Script project, replacing its source while retaining its Script Properties and spreadsheet IDs. Run `authorizeEmailSending` once from the Apps Script editor to grant the required email scope, then edit the existing web app deployment to publish a new version. Keep its current deployment URL and ensure the web app executes as the owner and is accessible to anyone.

The Apps Script handler saves each valid message before attempting either email. It sends a styled notification to the portfolio owner with the sender's details and message, and separately attempts a brief plain-text confirmation to the sender. The response distinguishes whether each `MailApp.sendEmail` call was accepted by Apps Script; this does not verify final inbox delivery or control Gmail's spam filtering. Check Apps Script → Executions for failures and check spam folders when testing.

The browser disables repeat submits while a request is in flight and reports save/notification/confirmation status from the API response. Run the Vercel Function locally with `vercel dev`; a static file server alone cannot run `/api/contact`.

## Visitor analytics

The existing Google Apps Script analytics integration remains in place. It receives page views, new-session and unique-visitor events, time spent, section views, and outbound-link clicks. The browser stores a random visitor ID and session timestamp in local storage. Event details include a coarse device and browser category, language, the referrer origin, and page path; raw user-agent strings and exact screen dimensions are not sent.

The analytics implementation does not include the Apps Script source, so backend storage and retention behavior cannot be confirmed from this repository.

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
