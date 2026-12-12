# Pratibha & Sumit — Wedding Invitation

A single-page wedding invitation site for Pratibha & Sumit · 31 January 2027 · Talai Bagh, Jaipur.

- `index.html` — the whole site, self-contained (fonts from Google Fonts, everything else inline). Includes the "Explore Jaipur" guest guide as an in-page overlay (opened from the FAQ) so the music keeps playing — no page navigation.
- `talai-bagh.jpg` — venue photo
- `favicon.svg` — flower tab icon
- `songs/` — music for the bottom player (add `songs/1.mp3` … `songs/10.mp3`; optional)

Deployed with Vercel. The RSVP form posts to a Google Apps Script web app that appends responses to a Google Sheet.

## Adding music

The bottom music player reads a `PLAYLIST` array near the end of `index.html`. Drop your audio files in a `songs/` folder (`songs/1.mp3`, `songs/2.mp3`, …) and set each track's `title` / `artist` in that array. Use music you have the rights to — the site is public. The player only appears once a track actually plays, so missing files are skipped automatically.
