// Creates a Stripe Checkout Session for the membership, with a card-required
// free trial that converts automatically. Returns the hosted checkout URL.
import { getUser, getProfile, updateProfile, bearer, jsonResponse } from "./_supa.js";
import { stripePost } from "./_stripe.js";

export const config = { runtime: "edge" };

export default async function handler(req) {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!process.env.STRIPE_SECRET_KEY) return jsonResponse({ error: "Billing is not configured yet." }, 500);

  const user = await getUser(bearer(req));
  if (!user || !user.id) return jsonResponse({ error: "Please sign in first.", code: "auth" }, 401);

  let body = {};
  try { body = await req.json(); } catch (_) {}
  const priceId = body.priceId;
  const valid = [process.env.STRIPE_PRICE_MONTHLY, process.env.STRIPE_PRICE_ANNUAL].filter(Boolean);
  if (!valid.includes(priceId)) return jsonResponse({ error: "Choose a valid plan." }, 400);

  const origin = body.origin || req.headers.get("origin") || process.env.SITE_URL || "";
  const trialDays = Number(process.env.TRIAL_DAYS || 7);

  const profile = await getProfile(user.id);

  let customerId = profile && profile.stripe_customer_id;
  if (!customerId) {
    const customer = await stripePost("customers", {
      email: user.email,
      metadata: { supabase_user_id: user.id },
    });
    customerId = customer.id;
    await updateProfile(user.id, { stripe_customer_id: customerId });
  }

  try {
    const session = await stripePost("checkout/sessions", {
      mode: "subscription",
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      subscription_data: { trial_period_days: trialDays },
      allow_promotion_codes: true,
      payment_method_collection: "always",
      success_url: `${origin}/?checkout=success`,
      cancel_url: `${origin}/?checkout=cancelled`,
    });
    return jsonResponse({ url: session.url });
  } catch (err) {
    return jsonResponse({ error: err.message }, 502);
  }
}
