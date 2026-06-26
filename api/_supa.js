// Shared Supabase helpers for the serverless functions (Edge runtime).
// Files prefixed with "_" are not exposed as routes by Vercel.

const URL = () => process.env.SUPABASE_URL;
const ANON = () => process.env.SUPABASE_ANON_KEY;
const SERVICE = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

// Validate a user's access token and return their auth user, or null.
export async function getUser(accessToken) {
  if (!accessToken) return null;
  const res = await fetch(`${URL()}/auth/v1/user`, {
    headers: { apikey: ANON(), Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return res.json();
}

// Read a profile row by user id using the service role (bypasses RLS).
export async function getProfile(userId) {
  const res = await fetch(
    `${URL()}/rest/v1/profiles?id=eq.${userId}&select=*`,
    { headers: serviceHeaders() }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

// Patch a profile row by user id (service role).
export async function updateProfile(userId, patch) {
  const res = await fetch(`${URL()}/rest/v1/profiles?id=eq.${userId}`, {
    method: "PATCH",
    headers: { ...serviceHeaders(), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(patch),
  });
  return res.ok;
}

// Find a profile by stripe_customer_id (service role).
export async function getProfileByCustomer(customerId) {
  const res = await fetch(
    `${URL()}/rest/v1/profiles?stripe_customer_id=eq.${customerId}&select=*`,
    { headers: serviceHeaders() }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

export function hasAccess(profile) {
  if (!profile) return false;
  return profile.subscription_status === "trialing" || profile.subscription_status === "active";
}

export function serviceHeaders() {
  return { apikey: SERVICE(), Authorization: `Bearer ${SERVICE()}` };
}

export function bearer(req) {
  const h = req.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7) : "";
}

export function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });
}
