// Előfizetés indítása, Stripe ügyfélportál, fióktörlés. Bejelentkezett felhasználó hívja.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const STRIPE = env("STRIPE_API_BASE") || "https://api.stripe.com";
const SITE = env("SITE_URL").replace(/\/$/, ""); // pl. https://pelda.hu
const cors = { "Access-Control-Allow-Origin": SITE ? new URL(SITE).origin : "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
class Fail extends Error { constructor(m: string, public status = 400) { super(m); } }

async function stripe(path: string, body: Record<string, string>, idem?: string) {
  const r = await fetch(`${STRIPE}/v1/${path}`, { method: "POST", headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`, ...(idem ? { "Idempotency-Key": idem } : {}) }, body: new URLSearchParams(body) });
  const d = await r.json();
  if (!r.ok) { console.error("stripe", path, d.error?.code, d.error?.message); throw new Fail("A fizetési szolgáltató most nem érhető el. Próbáld újra később.", 502); }
  return d;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    if (req.method !== "POST") throw new Fail("Hibás kérés.", 405);
    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const { data: { user } } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace("Bearer ", ""));
    if (!user) throw new Fail("Lépj be újra.", 401);
    const { action, workspace, plan } = await req.json();

    const { data: own, error } = await db.from("workspaces").select("id").eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    const { data: sub, error: e2 } = own ? await db.from("subscriptions").select("*").eq("workspace_id", own.id).maybeSingle() : { data: null, error: null };
    if (e2) throw e2;
    const live = sub && !["canceled", "incomplete_expired", "unpaid"].includes(sub.status);

    if (action === "delete_account") {
      if (live && !sub.cancel_at_period_end) throw new Fail("Előbb mondd le az előfizetésedet, utána törölheted a fiókot.", 409);
      // Előbb a fiók, utána a képek: ha a fióktörlés hibázik, semmi nem vész el.
      const { error } = await db.auth.admin.deleteUser(user.id);
      if (error) throw error;
      if (own) try {
        for (;;) {
          const { data: files, error } = await db.storage.from("receipts").list(own.id, { limit: 100 });
          if (error) throw error;
          if (!files.length) break;
          const { data: gone, error: e } = await db.storage.from("receipts").remove(files.map((f) => `${own.id}/${f.name}`));
          if (e) throw e;
          if (!gone?.length) throw new Error("no file removed");
        }
      } catch (e) { console.error("KEZI TORLES KELL, bizonylatkepek mappaja:", own.id, e); }
      return json({ ok: true });
    }

    if (!own || own.id !== workspace) throw new Fail("Ezt csak a napló tulajdonosa teheti meg.", 403);
    if (!SITE || !env("STRIPE_SECRET_KEY")) throw new Fail("A fizetés még nincs beállítva.", 503);
    const app = `${SITE}/app/`;

    if (action === "portal") {
      if (!sub) throw new Fail("Még nincs előfizetésed.");
      return json({ url: (await stripe("billing_portal/sessions", { customer: sub.stripe_customer_id, return_url: `${app}#fiok` })).url });
    }
    if (action === "checkout") {
      const price = ({ month: env("PRICE_MONTH"), year: env("PRICE_YEAR"), biz: env("PRICE_BIZ") } as Record<string, string>)[plan];
      if (!price) throw new Fail("Ez a csomag most nem választható.");
      if (live) throw new Fail("Már van élő előfizetésed.", 409);
      const s = await stripe("checkout/sessions", {
        mode: "subscription", locale: "hu", "line_items[0][price]": price, "line_items[0][quantity]": "1",
        success_url: `${app}?fizetes=kesz#fiok`, cancel_url: `${app}#fiok`, client_reference_id: own.id,
        "subscription_data[metadata][workspace_id]": own.id, billing_address_collection: "required", "tax_id_collection[enabled]": "true",
        ...(sub ? { customer: sub.stripe_customer_id, "customer_update[name]": "auto", "customer_update[address]": "auto" } : { customer_email: user.email! }),
      }, `${own.id}-${plan}-${Math.floor(Date.now() / 600000)}`);
      return json({ url: s.url });
    }
    throw new Fail("Hibás kérés.");
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Ez most nem sikerült. Próbáld újra később." }, 500);
  }
});
