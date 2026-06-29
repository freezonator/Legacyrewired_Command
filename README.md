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

## Membership and accounts

Pastors sign in with a magic link (no password). A 7-day free trial requires a card
through Stripe Checkout and converts automatically to $8.99/month or $47/year unless
cancelled. Every study is saved to the pastor's private history, which they can
reopen, copy, print, or export as Markdown. Access is gated server-side: a study only
runs while the membership is `trialing` or `active`.

Full wiring instructions (Supabase, Stripe, Vercel env vars, the legacyrewired.com
domain, and an end-to-end test with a Stripe test card) live in **`SETUP.md`**.

## Architecture

- `public/` is an installable PWA (HTML, CSS, vanilla JS, a service worker, a web
  manifest, and generated icons). No build step, no framework. It loads the Supabase
  JS client from a CDN for auth.
- `api/` holds Vercel Edge Functions:
  - `exegesis.js` runs the exegete brief through Claude with streaming, gated by the
    membership check.
  - `config.js` serves the public config (Supabase URL/anon key, price IDs) to the
    browser from environment variables.
  - `checkout.js` and `portal.js` create Stripe Checkout and Billing Portal sessions.
  - `sync.js` reconciles a subscription straight from Stripe after checkout, so a new
    member activates even before the webhook fires.
  - `stripe-webhook.js` verifies Stripe signatures with Web Crypto and syncs each
    subscription's state onto the user's profile for the ongoing lifecycle.
  - `_supa.js` and `_stripe.js` are shared helpers (the `_` prefix keeps them off the
    public routes). Stripe is called over its REST API with `fetch`, so the functions
    carry no npm dependency.
- `supabase/schema.sql` defines the `profiles` and `studies` tables, row-level
  security, and the signup trigger.
- All secrets (Anthropic, Supabase service role, Stripe secret + webhook) live only on
  the server as environment variables and never reach the browser.

## Deploy

See **`SETUP.md`** for the step-by-step. In short: import the repo into Vercel, set
the environment variables from `.env.example`, run `supabase/schema.sql` on the
Supabase project, create the Stripe products and webhook, and add the domain.
`ANTHROPIC_MODEL` defaults to `claude-sonnet-4-6`; set it to `claude-opus-4-8` for the
deepest work at higher cost.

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
