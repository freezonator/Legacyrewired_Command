// Returns the public configuration the browser needs. These values are safe to
// expose: the Supabase anon key and Stripe price IDs are public by design.
export const config = { runtime: "edge" };

export default function handler() {
  return new Response(
    JSON.stringify({
      supabaseUrl: process.env.SUPABASE_URL || "",
      supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
      priceMonthly: process.env.STRIPE_PRICE_MONTHLY || "",
      priceAnnual: process.env.STRIPE_PRICE_ANNUAL || "",
      priceMonthlyLabel: process.env.PRICE_MONTHLY_LABEL || "$8.99 / month",
      priceAnnualLabel: process.env.PRICE_ANNUAL_LABEL || "$47 / year",
      trialDays: Number(process.env.TRIAL_DAYS || 7),
      configured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
      billingConfigured: Boolean(process.env.STRIPE_PRICE_MONTHLY && process.env.STRIPE_PRICE_ANNUAL),
    }),
    { headers: { "content-type": "application/json", "cache-control": "no-store" } }
  );
}
