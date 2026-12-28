# Pratibha & Sumit — Wedding Invitation

A single-page wedding invitation site for Pratibha & Sumit · 31 January 2027 · Talai Bagh, Jaipur.

- `index.html` — the whole site, self-contained (fonts from Google Fonts, everything else inline). Includes the "Explore Jaipur" guest guide as an in-page overlay (opened from the FAQ) so the music keeps playing — no page navigation.
- `talai-bagh.jpg` — venue photo
- `favicon.svg` — flower tab icon
- `songs/` — music for the bottom player (add `songs/1.mp3` … `songs/10.mp3`; optional)
- `google-apps-script.gs` — the Apps Script behind the RSVP form **and** the guest wishes (not served; paste into the Sheet's Apps Script and deploy)
- `planner/` — the family's private planning page (timeline, details, photos). A separate Vercel project with its own address; see `planner/README.md`. `.vercelignore` keeps it off this site

Deployed with Vercel. The RSVP form posts to a Google Apps Script web app that appends responses to a Google Sheet.

## Guest wishes (the floating bubbles)

Guests can leave a short wish in the **Blessings & Wishes** section; it floats up across the page as a bubble, and everyone's recent wishes drift by on each visit. Wishes are stored in a **Messages** tab of the same Google Sheet and read back via JSONP.

For the bubbles to show real wishes, the Apps Script must be redeployed with the version in `google-apps-script.gs` (it adds a `Messages` tab + a `doGet` feed). Edit the **existing** deployment (keep the same `/exec` URL) so `RSVP_ENDPOINT` in `index.html` doesn't need to change. Until then, submitting still works and a guest sees their own wish float, but others' wishes won't load.

## Adding music

The bottom music player reads a `PLAYLIST` array near the end of `index.html`. Drop your audio files in a `songs/` folder (`songs/1.mp3`, `songs/2.mp3`, …) and set each track's `title` / `artist` in that array. Use music you have the rights to — the site is public. The player only appears once a track actually plays, so missing files are skipped automatically.
