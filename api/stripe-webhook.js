// Stripe webhook: keeps each profile's subscription state in sync with Stripe.
// Verifies the signature with Web Crypto, then updates the profile via the
// Supabase service role.
import { verifySignature, subscriptionPatch, stripeGet } from "./_stripe.js";
import { updateProfile, getProfileByCustomer } from "./_supa.js";

export const config = { runtime: "edge" };

export default async function handler(req) {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook not configured", { status: 500 });

  const sig = req.headers.get("stripe-signature");
  const raw = await req.text();

  const ok = await verifySignature(raw, sig, secret);
  if (!ok) return new Response("Signature verification failed", { status: 400 });

  let event;
  try { event = JSON.parse(raw); } catch (_) { return new Response("Bad payload", { status: 400 }); }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object;
        if (s.subscription) {
          const sub = await stripeGet(`subscriptions/${s.subscription}`);
          const patch = { stripe_customer_id: s.customer, ...subscriptionPatch(sub) };
          if (s.client_reference_id) await updateProfile(s.client_reference_id, patch);
          else {
            const p = await getProfileByCustomer(s.customer);
            if (p) await updateProfile(p.id, patch);
          }
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object;
        const patch = subscriptionPatch(sub);
        if (event.type === "customer.subscription.deleted") patch.subscription_status = "canceled";
        const p = await getProfileByCustomer(sub.customer);
        if (p) await updateProfile(p.id, patch);
        break;
      }
      default:
        break;
    }
  } catch (err) {
    return new Response(`Handler error: ${err.message}`, { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}
