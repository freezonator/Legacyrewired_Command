# Setup: accounts, history, and membership

This turns the static exegesis tool into a real product: magic-link accounts,
saved search history, and a 7-day-trial membership ($8.99/month or $47/year).
It runs on Vercel (hosting + serverless functions), Supabase (auth + database),
Stripe (billing), and Claude (the exegesis itself).

Work top to bottom. Anything marked **(you)** is a dashboard step only you can do
because it needs your login or a payment method. Everything else is already in code.

---

## Already done for you

- **Supabase project `exegetes-desk`** created and the schema applied (tables,
  row-level security, signup trigger, hardened functions, zero security advisories).
- **Stripe live products created** on your account (Christopher Friesen):
  - Product: "The Exegete's Desk Membership" (`prod_UnOjuCi1oXH4xR`)
  - Monthly $8.99 USD: `price_1TnnvtGD4z68Wmr7mV5HyjqH`
  - Annual $47 USD: `price_1Tnnw1GD4z68Wmr722qOQien`

### Ready-to-paste environment values

```
SUPABASE_URL=https://khusyywwlyjwovitckry.supabase.co
SUPABASE_ANON_KEY=sb_publishable_wLAjwr_nGc2gaHbLVUsjAA_gDeAoX5k
STRIPE_PRICE_MONTHLY=price_1TnnvtGD4z68Wmr7mV5HyjqH
STRIPE_PRICE_ANNUAL=price_1Tnnw1GD4z68Wmr722qOQien
TRIAL_DAYS=7
```

You still need to add three secrets you copy from dashboards:
`SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY` (`sk_live_...`), `STRIPE_WEBHOOK_SECRET`,
plus your `ANTHROPIC_API_KEY`.

---

## 1. Supabase project and database

1. **(you)** Upgrade the Supabase org to Pro so a dedicated project can be created
   (free tier caps you at 2 active projects and you are at the cap):
   app.supabase.com → org `info@christopherfriesen.com` → **Billing → Upgrade**.
2. Tell me once it is upgraded. I will create the `exegetes-desk` project and run
   `supabase/schema.sql` for you. If you would rather do it yourself: create the
   project, open **SQL Editor**, paste the contents of `supabase/schema.sql`, run it.
3. **(you)** Auth settings in the new project:
   - **Authentication → Providers → Email**: turn ON, and enable **magic link**.
     Turn OFF "confirm email" friction if you want one-tap (magic link already
     verifies the address).
   - **Authentication → URL Configuration**: set **Site URL** to your live URL
     (e.g. `https://legacyrewired.com`) and add it under **Redirect URLs**, plus
     your Vercel preview URL while testing.
   - **(you, before launch)** **Authentication → Emails → SMTP**: add your own SMTP
     (e.g. Resend, Postmark, SendGrid). Supabase's built-in email is rate-limited
     and not meant for production sign-ins.
4. Copy these into Vercel later (step 4): **Project URL**, **anon/publishable key**,
   and **service_role key** (Settings → API).

## 2. Stripe membership (LIVE products already created)

The product and both prices already exist in your **live** account (IDs above), and
the 7-day trial is applied automatically at checkout via `TRIAL_DAYS`. Two steps remain:

1. **(you)** Developers → **API keys**: copy the **live secret key** (`sk_live_...`)
   → `STRIPE_SECRET_KEY`.
2. **(you)** After the first Vercel deploy (step 3), Developers → **Webhooks** →
   **Add endpoint**:
   - URL: `https://legacyrewired.com/api/stripe-webhook` (use your actual final URL;
     if you launch on the vercel.app domain or a subdomain first, use that instead).
   - Events: `checkout.session.completed`, `customer.subscription.created`,
     `customer.subscription.updated`, `customer.subscription.deleted`.
   - Copy the **Signing secret** (`whsec_...`) → `STRIPE_WEBHOOK_SECRET`, then redeploy.

The app also reconciles a subscription directly from Stripe right after checkout
(`/api/sync`), so a new member is activated even before the webhook is in place. The
webhook is what keeps things correct afterward (renewals, cancellations, card failures),
so do add it.

### A note on test vs live

These are live prices, so end-to-end testing uses a real card. To rehearse safely
without charging yourself, either use a small amount and refund it, or flip the Stripe
dashboard to **test mode**, recreate the same two prices there, and use test key +
test price IDs in a Vercel preview environment with card `4242 4242 4242 4242`.

## 3. Deploy on Vercel

1. **(you)** Import `freezonator/legacyrewired_command` at vercel.com → **Add New
   → Project**. No framework preset; it serves `public/` statically and runs `api/`
   as Edge Functions.
2. Deploy once to get the URL (you will need it for the Stripe webhook above).

## 4. Environment variables (Vercel → Settings → Environment Variables)

Set every key from `.env.example`. The required ones:

```
ANTHROPIC_API_KEY            your Anthropic key
SUPABASE_URL                 https://<project>.supabase.co
SUPABASE_ANON_KEY            anon/publishable key (public)
SUPABASE_SERVICE_ROLE_KEY    service_role key (SECRET)
STRIPE_SECRET_KEY            sk_test_... (then sk_live_... at launch)
STRIPE_PRICE_MONTHLY         price_... for $8.99/mo
STRIPE_PRICE_ANNUAL          price_... for $47/yr
STRIPE_WEBHOOK_SECRET        whsec_... from the webhook endpoint
```

Redeploy after setting them (Vercel only injects env vars on a fresh build).

## 5. Connect legacyrewired.com

**(you)** Vercel → Project → **Settings → Domains** → add `legacyrewired.com`
(or a subdomain like `study.legacyrewired.com`). Follow the DNS instructions Vercel
shows. Then update **SITE_URL** and the Supabase **Site URL / Redirect URLs** to match.

## 6. Test the whole loop (test mode)

1. Open the site, enter your email, choose a referral source, request the magic link,
   and click it from the same device.
2. You land on the paywall. Pick a plan. In Stripe test checkout use card
   `4242 4242 4242 4242`, any future expiry, any CVC.
3. You return to the app with a "Free trial: 7 days left" pill. Run a passage and a
   theme. Confirm they appear under **History**, and that **Copy / Print / Export**
   all work.
4. In Stripe test dashboard, open the customer and cancel; confirm the app drops you
   back to the paywall on next load.

## 7. Go live

Flip Stripe to **live mode**, recreate the product/prices (or copy them), make a live
webhook endpoint, and swap the four Stripe values in Vercel for their live versions
(`sk_live_...`, live `price_...`, live `whsec_...`). Nothing else changes.

---

### How access is decided

A pastor can run studies only while their profile's `subscription_status` is
`trialing` or `active`. Stripe drives that value through the webhook: checkout starts
the trial (`trialing`), the first successful charge flips it to `active`, and a
cancellation flips it to `canceled`, which sends them back to the paywall. The
gate is enforced server-side in `api/exegesis.js`, not just hidden in the UI.
