import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { ApiError } from "../_shared/api.ts";
import { sign, verifySignature } from "../_shared/hmac.ts";
import { checkOrder, hashOrder, parseOrder, priceFor, SupplierRef, TariffRef } from "../orders/order.ts";
import { handleDelivery } from "../deliveryUpdated/delivery.ts";

// Malterie du Rhône dans seed.sql : franco 900 €, port 45 €, minimum 300 €
const supplier: SupplierRef = {
  id: "sup-malterie-rhone",
  minimum_order_excl_tax: "300",
  shipping_fee_excl_tax: "45",
  free_shipping_threshold_excl_tax: "900",
};
const pilsen: TariffRef = {
  id: "tar-0001", supplier_id: "sup-malterie-rhone", article_id: "art-malt-pilsen", packaging_id: "pkg-malt-pilsen-sac-25kg",
  unit_price_excl_tax: "28.5", tiers: [{ minQuantity: 40, unitPriceExclTax: 25.65 }, { minQuantity: 10, unitPriceExclTax: 27.07 }],
  effective_date: "2026-12-01", end_date: "2027-11-30",
};
const autre: TariffRef = { ...pilsen, id: "tar-0031", supplier_id: "sup-malts-alpes" };
const tariffs = new Map([[pilsen.id, pilsen], [autre.id, autre]]);
const TODAY = "2026-12-15";

const order = (quantity: number, unitPriceExclTax: number, shippingFeeExclTax: number, tariffId = "tar-0001") => ({
  id: "ord-2026-0001",
  supplierId: "sup-malterie-rhone",
  deliveryTo: { type: "cooperative", breweryId: null },
  breweryIds: ["brw-saint-clair"],
  lines: [{ tariffId, articleId: "art-malt-pilsen", packagingId: "pkg-malt-pilsen-sac-25kg", quantity, unitPriceExclTax }],
  shippingFeeExclTax,
});

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as ApiError).code;
  }
  return "OK";
};

Deno.test("palier : le plus haut atteint, sinon le prix de base", () => {
  assertEquals(priceFor(pilsen, 5), 28.5);
  assertEquals(priceFor(pilsen, 10), 27.07);
  assertEquals(priceFor(pilsen, 39), 27.07);
  assertEquals(priceFor(pilsen, 40), 25.65);
});

Deno.test("commande sous le franco : port du fournisseur, total = lignes + port", () => {
  const r = checkOrder(parseOrder(order(20, 27.07, 45)), supplier, tariffs, TODAY);
  assertEquals(r, { linesTotal: 541.4, shippingFee: 45, total: 586.4 });
});

Deno.test("commande au-dessus du franco : port à 0", () => {
  const r = checkOrder(parseOrder(order(40, 25.65, 0)), supplier, tariffs, TODAY);
  assertEquals(r, { linesTotal: 1026, shippingFee: 0, total: 1026 });
});

Deno.test("refus : minimum, prix, port, tarif d'un autre fournisseur ou expiré", () => {
  assertEquals(code(() => checkOrder(parseOrder(order(5, 28.5, 45)), supplier, tariffs, TODAY)), "ORDER_BELOW_MINIMUM");
  assertEquals(code(() => checkOrder(parseOrder(order(20, 28.5, 45)), supplier, tariffs, TODAY)), "INVALID_PARAMETER");
  assertEquals(code(() => checkOrder(parseOrder(order(20, 27.07, 0)), supplier, tariffs, TODAY)), "INVALID_PARAMETER");
  assertEquals(code(() => checkOrder(parseOrder(order(20, 27.07, 45, "tar-0031")), supplier, tariffs, TODAY)), "INVALID_PARAMETER");
  assertEquals(code(() => checkOrder(parseOrder(order(20, 27.07, 45, "tar-9999")), supplier, tariffs, TODAY)), "INVALID_PARAMETER");
  assertEquals(code(() => checkOrder(parseOrder(order(20, 27.07, 45)), supplier, tariffs, "2027-12-01")), "INVALID_PARAMETER");
});

Deno.test("fournisseur sans franco : le port s'applique toujours ; sans port : 0", () => {
  const sansFranco = { ...supplier, free_shipping_threshold_excl_tax: null };
  assertEquals(checkOrder(parseOrder(order(40, 25.65, 45)), sansFranco, tariffs, TODAY).shippingFee, 45);
  const sansPort = { ...supplier, shipping_fee_excl_tax: null };
  assertEquals(checkOrder(parseOrder(order(20, 27.07, 0)), sansPort, tariffs, TODAY).shippingFee, 0);
});

Deno.test("forme de la requête : champs obligatoires", () => {
  const ok = order(20, 27.07, 45);
  for (const broken of [
    { ...ok, lines: [] },
    { ...ok, shippingFeeExclTax: undefined },
    { ...ok, deliveryTo: { type: "brewery", breweryId: null } },
    { ...ok, lines: [ok.lines[0], ok.lines[0]] },
    { ...ok, requestedDeliveryDate: "12/01/2027" },
  ]) {
    assertThrows(() => parseOrder(broken), ApiError);
  }
});

Deno.test("idempotence : même contenu = même empreinte", async () => {
  const a = await hashOrder(parseOrder(order(20, 27.07, 45)));
  assertEquals(a, await hashOrder(parseOrder(JSON.parse(JSON.stringify(order(20, 27.07, 45))))));
  assertEquals(a === await hashOrder(parseOrder(order(21, 27.07, 45))), false);
});

const event = JSON.stringify({
  deliveryId: "dlv-1", orderId: "ord-2026-0001", supplierId: "sup-malterie-rhone", status: "partial",
  expectedDate: "2027-01-12", occurredAt: "2027-01-12T09:40:00Z",
  lines: [{ articleId: "art-malt-pilsen", orderedQuantity: 20, receivedQuantity: 18 }],
});
const signed = async (secret: string, body: string, ts = Math.floor(Date.now() / 1000)) =>
  new Request("http://x/deliveryUpdated", {
    method: "POST",
    body,
    headers: { "X-Timestamp": String(ts), "X-Signature": await sign(secret, String(ts), body) },
  });

Deno.test("signature : bonne signature acceptée, fausse ou trop vieille refusée", async () => {
  await verifySignature(await signed("s3cret", event), event, "s3cret");
  await assertRejects(async () => verifySignature(await signed("autre", event), event, "s3cret"), ApiError);
  await assertRejects(async () => verifySignature(await signed("s3cret", event, 1_700_000_000), event, "s3cret"), ApiError);
});

Deno.test("deliveryUpdated : 204 et enregistrement, 401 si signature fausse, 503 sans secret", async () => {
  const saved: unknown[] = [];
  const save = (row: unknown) => { saved.push(row); return Promise.resolve(); };
  assertEquals((await handleDelivery(await signed("s3cret", event), "s3cret", save)).status, 204);
  assertEquals(saved.length, 1);
  assertEquals((await handleDelivery(await signed("faux", event), "s3cret", save)).status, 401);
  assertEquals((await handleDelivery(await signed("s3cret", event), undefined, save)).status, 503);
  const sansStatut = JSON.stringify({ ...JSON.parse(event), status: "lost" });
  assertEquals((await handleDelivery(await signed("s3cret", sansStatut), "s3cret", save)).status, 400);
  assertEquals(saved.length, 1);
});
