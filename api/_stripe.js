// Stripe over its REST API using fetch, so the Edge functions stay tiny and have
// no npm dependency. Includes Web Crypto webhook signature verification.

const BASE = "https://api.stripe.com/v1";

function key() { return process.env.STRIPE_SECRET_KEY; }

// Flatten nested params into application/x-www-form-urlencoded (Stripe's format).
function encode(params, prefix, out) {
  out = out || new URLSearchParams();
  for (const k in params) {
    const v = params[k];
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item && typeof item === "object") encode(item, `${name}[${i}]`, out);
        else out.append(`${name}[${i}]`, String(item));
      });
    } else if (typeof v === "object") {
      encode(v, name, out);
    } else {
      out.append(name, String(v));
    }
  }
  return out;
}

export async function stripePost(path, params) {
  const res = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: encode(params).toString(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || `Stripe error ${res.status}`);
  return data;
}

export async function stripeGet(path) {
  const res = await fetch(`${BASE}/${path}`, {
    headers: { Authorization: `Bearer ${key()}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || `Stripe error ${res.status}`);
  return data;
}

// Verify a Stripe webhook signature (scheme v1, HMAC-SHA256) with Web Crypto.
export async function verifySignature(payload, header, secret, toleranceSec = 300) {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((p) => p.split("=").map((s) => s.trim()))
  );
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;

  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(`${t}.${payload}`));
  const expected = [...new Uint8Array(sigBuf)].map((b) => b.toString(16).padStart(2, "0")).join("");

  if (expected.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ v1.charCodeAt(i);
  if (diff !== 0) return false;

  // Optional replay window check.
  const age = Math.floor(Date.now() / 1000) - Number(t);
  return !(toleranceSec && age > toleranceSec);
}

export function planForPrice(priceId) {
  if (priceId && priceId === process.env.STRIPE_PRICE_ANNUAL) return "annual";
  if (priceId && priceId === process.env.STRIPE_PRICE_MONTHLY) return "monthly";
  return null;
}

// Translate a Stripe subscription object into the columns we keep on profiles.
export function subscriptionPatch(sub) {
  const item = sub.items && sub.items.data && sub.items.data[0];
  const priceId = item && item.price && item.price.id;
  return {
    subscription_status: sub.status,
    plan: planForPrice(priceId),
    current_period_end: sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null,
    trial_ends_at: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
  };
}
