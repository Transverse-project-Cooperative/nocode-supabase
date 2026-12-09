import { assertEquals } from "jsr:@std/assert@1";
import { handle, paging, updatedSince } from "../_shared/api.ts";
import { toTariff } from "../tariffs/tariff.ts";

Deno.env.set("TECHLEAD_API_KEY", "cle-de-test");
Deno.env.set("N8N_API_KEY", "cle-n8n");
const ok = handle((url) => Promise.resolve(Response.json({ path: url.pathname })));
const req = (path: string, key?: string, method = "GET") =>
  new Request("http://x" + path, { method, headers: key ? { "X-API-Key": key } : {} });

Deno.test("clé absente ou fausse : 401 au format du contrat", async () => {
  for (const key of [undefined, "mauvaise"]) {
    const res = await ok(req("/breweries", key));
    assertEquals(res.status, 401);
    assertEquals((await res.json()).code, "UNAUTHORIZED");
  }
});

Deno.test("bonne clé : la requête passe", async () => {
  assertEquals((await ok(req("/breweries", "cle-de-test"))).status, 200);
});

Deno.test("méthode non prévue : 400", async () => {
  assertEquals((await ok(req("/breweries", "cle-de-test", "POST"))).status, 400);
});

Deno.test("pagination : valeurs par défaut et bornes", async () => {
  assertEquals(paging(new URL("http://x/")), { page: 1, limit: 50, from: 0, to: 49 });
  assertEquals(paging(new URL("http://x/?page=3&limit=10")), { page: 3, limit: 10, from: 20, to: 29 });
  const bad = handle((url) => { paging(url); return Promise.resolve(new Response()); });
  for (const q of ["?limit=101", "?limit=0", "?page=0", "?page=abc"]) {
    const res = await bad(req("/x" + q, "cle-de-test"));
    assertEquals(res.status, 400);
    assertEquals((await res.json()).code, "INVALID_PARAMETER");
  }
});

Deno.test("updatedSince : date ISO avec fuseau obligatoire", async () => {
  assertEquals(updatedSince(new URL("http://x/?updatedSince=2026-12-07T02:00:00Z")), "2026-12-07T02:00:00.000Z");
  assertEquals(updatedSince(new URL("http://x/")), null);
  const h = handle((url) => { updatedSince(url); return Promise.resolve(new Response()); });
  for (const v of ["hier", "2026-12-07", "2026-12-07T02:00:00"]) {
    const res = await h(req("/x?updatedSince=" + v, "cle-de-test"));
    assertEquals(res.status, 400);
    assertEquals((await res.json()).details, { parameter: "updatedSince" });
  }
});

Deno.test("tarif : forme du contrat, paliers triés, plus de minimum par tarif", () => {
  const row = {
    id: "tar-0001", contract_id: "ctr-1", supplier_id: "sup-1", article_id: "art-1", packaging_id: "pkg-1",
    unit_price_excl_tax: "28.50",
    tiers: [{ minQuantity: 160, unitPriceExclTax: 25.4 }, { minQuantity: 80, unitPriceExclTax: 26.9 }],
    delivery_lead_time_days: null, effective_date: "2026-12-01", end_date: null, updated_at: "2026-12-08T10:00:00Z",
  };
  const t = toTariff(row);
  assertEquals(t.unitPriceExclTax, 28.5);
  assertEquals("minimumOrder" in t, false);
  assertEquals(t.tiers.map((x) => x.minQuantity), [80, 160]);
  assertEquals(toTariff({ ...row, tiers: null }).tiers, []);
});

Deno.test("la clé de notre n8n est acceptée aussi", async () => {
  assertEquals((await ok(req("/breweries", "cle-n8n"))).status, 200);
});
