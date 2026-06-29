// Reconciles a member's subscription state directly from Stripe and writes it to
// their profile. Called by the browser when returning from checkout (and on a
// manual refresh), so activation does not depend on the webhook having fired.
import { getUser, getProfile, updateProfile, bearer, jsonResponse } from "./_supa.js";
import { stripeGet, subscriptionPatch } from "./_stripe.js";

export const config = { runtime: "edge" };

export default async function handler(req) {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!process.env.STRIPE_SECRET_KEY) return jsonResponse({ status: "none" });

  const user = await getUser(bearer(req));
  if (!user || !user.id) return jsonResponse({ error: "Please sign in first.", code: "auth" }, 401);

  const profile = await getProfile(user.id);
  if (!profile || !profile.stripe_customer_id) {
    return jsonResponse({ status: profile ? profile.subscription_status : "none" });
  }

  try {
    const list = await stripeGet(
      `subscriptions?customer=${profile.stripe_customer_id}&status=all&limit=1`
    );
    const sub = list.data && list.data[0];
    if (!sub) return jsonResponse({ status: profile.subscription_status || "none" });
    const patch = subscriptionPatch(sub);
    await updateProfile(user.id, patch);
    return jsonResponse({ status: patch.subscription_status, plan: patch.plan, trial_ends_at: patch.trial_ends_at });
  } catch (err) {
    return jsonResponse({ error: err.message }, 502);
  }
}
