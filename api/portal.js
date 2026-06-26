// Opens the Stripe Billing Portal so a member can update their card, switch
// plans, or cancel. Returns the portal URL.
import { getUser, getProfile, bearer, jsonResponse } from "./_supa.js";
import { stripePost } from "./_stripe.js";

export const config = { runtime: "edge" };

export default async function handler(req) {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!process.env.STRIPE_SECRET_KEY) return jsonResponse({ error: "Billing is not configured yet." }, 500);

  const user = await getUser(bearer(req));
  if (!user || !user.id) return jsonResponse({ error: "Please sign in first.", code: "auth" }, 401);

  const profile = await getProfile(user.id);
  if (!profile || !profile.stripe_customer_id) {
    return jsonResponse({ error: "No billing account found yet." }, 400);
  }

  let body = {};
  try { body = await req.json(); } catch (_) {}
  const origin = body.origin || req.headers.get("origin") || process.env.SITE_URL || "";

  try {
    const session = await stripePost("billing_portal/sessions", {
      customer: profile.stripe_customer_id,
      return_url: `${origin}/`,
    });
    return jsonResponse({ url: session.url });
  } catch (err) {
    return jsonResponse({ error: err.message }, 502);
  }
}
