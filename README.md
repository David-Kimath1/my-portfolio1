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
- Contact form with client-side validation and submission feedback.
- Google Apps Script integration for contact submissions and visitor analytics.
- Reduced-motion support, keyboard focus styling, and non-JavaScript content visibility.

## Contact form integration

The form posts URL-encoded fields (`action=saveMessage`, `status`, `timestamp`, `name`, `email`, and `message`) to the unified Google Apps Script endpoint already used by the portfolio. The client only reports success when the endpoint responds with `Success`. If it cannot confirm delivery, visitors are prompted to contact David by email instead.

The Apps Script source is not part of this repository. The production contact flow has not been independently verified from this static project; confirm the deployed script and its message-storage and notification behavior before relying on it.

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
