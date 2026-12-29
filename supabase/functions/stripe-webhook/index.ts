// A Stripe hívja. Aláírást ellenőriz, majd az előfizetés aktuális állapotát kéri le, így az események sorrendje nem számít.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const STRIPE = env("STRIPE_API_BASE") || "https://api.stripe.com";

export async function verify(body: string, header: string, secret: string, now = Date.now() / 1000) {
  const parts = header.split(",").map((p) => p.split("=", 2)), t = parts.find(([k]) => k === "t")?.[1];
  if (!secret || !t || !(Math.abs(now - Number(t)) <= 300)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const [k, v] of parts) {
    if (k !== "v1" || !/^[0-9a-f]{64}$/.test(v ?? "")) continue;
    const sig = Uint8Array.from(v.match(/../g)!, (h) => parseInt(h, 16));
    if (await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(`${t}.${body}`))) return true;
  }
  return false;
}

Deno.serve(async (req) => {
  const body = await req.text();
  if (!await verify(body, req.headers.get("stripe-signature") ?? "", env("STRIPE_WEBHOOK_SECRET"))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(body), o = ev.data.object;
  const id = ev.type.startsWith("customer.subscription.") ? o.id : ev.type === "checkout.session.completed" ? o.subscription : null;
  if (!id) return new Response("ignored");

  const r = await fetch(`${STRIPE}/v1/subscriptions/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}` } });
  if (!r.ok) { console.error("stripe subscription", r.status); return new Response("retry", { status: 500 }); }
  const s = await r.json(), item = s.items.data[0], ws = s.metadata?.workspace_id;
  const plan = ({ [env("PRICE_MONTH")]: "month", [env("PRICE_YEAR")]: "year", [env("PRICE_BIZ")]: "biz" } as Record<string, string>)[item.price.id];
  if (!ws || !plan) { console.error("unknown workspace or price", s.id, item.price.id); return new Response("ignored"); }

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  // Egy régi, lezárt előfizetés eseménye nem írhatja felül az újat.
  const { data: cur, error: e1 } = await db.from("subscriptions").select("stripe_subscription_id,status").eq("workspace_id", ws).maybeSingle();
  if (e1) { console.error(e1); return new Response("retry", { status: 500 }); }
  if (cur && cur.stripe_subscription_id !== s.id && ["active", "trialing", "past_due"].includes(cur.status) && !["active", "trialing"].includes(s.status)) return new Response("stale");
  const end = s.current_period_end ?? item.current_period_end; // az újabb API-verzióban a tételen van
  const { error } = await db.from("subscriptions").upsert({
    workspace_id: ws, plan, status: s.status, current_period_end: end ? new Date(end * 1000).toISOString() : null,
    cancel_at_period_end: !!(s.cancel_at_period_end || s.cancel_at), stripe_customer_id: s.customer, stripe_subscription_id: s.id, updated_at: new Date().toISOString(),
  });
  if (error?.code === "23503") return new Response("account deleted");
  if (error) { console.error(error); return new Response("retry", { status: 500 }); }
  return new Response("ok");
});
