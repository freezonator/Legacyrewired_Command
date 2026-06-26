# The Exegete's Desk

A mobile-installable web app that gives pastors honest, rigorous, tradition-aware
biblical exegesis. A pastor declares their tradition once, then either studies a
single passage or traces a theme such as the role of women from the Torah through
the New Testament. The heavy lifting is done by Claude, running a carefully written
exegete brief on the server so the original-language work, historical context, and
pastoral application stay disciplined and honest to the manuscripts.

## What it does

- **Study a passage.** Enter a reference (for example `Ephesians 2:8-10`), pick an
  anchor translation (NASB by default), and get the full study: historical and
  political context, the Hebrew Torah lens, the original language word by word,
  what the first hearers actually experienced, what it means across the whole
  canon, application through your tradition, two sermon angles, a small-group
  question, a translation watch, and one question to sit with before preaching.
- **Trace a theme.** Enter a theme and get a canonical study that walks it from the
  Torah through the Prophets and Writings, the Second Temple background, and into
  the Gospels, Acts, the Epistles, and Revelation, then synthesizes and applies it
  through your tradition.
- **Installable.** On Android and desktop Chrome there is an Install button. On
  iPhone and iPad, use Safari's Share menu then Add to Home Screen. It then opens
  full screen with its own icon like a native app.

## Architecture

- `public/` is a static, installable PWA (HTML, CSS, vanilla JS, a service worker,
  a web manifest, and generated icons). No build step, no framework.
- `api/exegesis.js` is a Vercel Edge Function. It holds the exegete instructions,
  injects the pastor's declared tradition and chosen translation, calls the Claude
  Messages API with streaming, and re-streams the text to the browser.
- The Anthropic API key lives only on the server as an environment variable. It is
  never shipped to the browser.

## Deploy on Vercel

1. Import this repository into Vercel (no framework preset needed; it serves
   `public/` statically and runs `api/` as functions).
2. In **Project Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY` — your Anthropic API key (required).
   - `ANTHROPIC_MODEL` — optional, defaults to `claude-sonnet-4-6` (fast and
     cost-effective). Set to `claude-opus-4-8` for the deepest original-language
     and theological work at higher cost.
3. Deploy. Open the URL on your phone and install it.

## Local notes

- Regenerate the icons (after editing `scripts/make_icons.py`) with `npm run icons`.
  It needs only Python 3, no third-party libraries.
- The exegete brief lives in `api/exegesis.js`. Edit the prompt there to tune
  voice, sections, or sources.

## A note on honesty

The tool is built to serve the text, not a tribe. It will not twist the original
languages to validate a position the manuscripts do not support, it will not
caricature traditions that differ from the declared lens, and it will not write the
sermon for you. The pastor preaches. The tool serves.
