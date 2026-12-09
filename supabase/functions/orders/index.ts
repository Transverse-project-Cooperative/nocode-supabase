// POST /orders : commande Tech Lead pour une centrale. GET /orders/{orderId} : où en est sa transmission.
// Contrat 0.8.0. La transmission à la centrale (n8n vers le simulateur) part de la table orders.
import { ApiError, db, failOn, json, serve } from "../_shared/api.ts";
import { checkOrder, hashOrder, OrderRow, parseOrder, TariffRef, toOrder } from "./order.ts";

function orderIdFrom(url: URL): string | null {
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.lastIndexOf("orders");
  return i >= 0 && parts[i + 1] ? decodeURIComponent(parts[i + 1]) : null;
}

async function readOrder(id: string): Promise<OrderRow & { request_hash: string } | null> {
  const { data, error } = await db().from("orders").select("*").eq("id", id).maybeSingle();
  failOn(error);
  return data;
}

serve(async (url, req) => {
  if (req.method === "GET") {
    const id = orderIdFrom(url);
    if (!id) throw new ApiError("INVALID_PARAMETER", "Identifiant de commande manquant : GET /orders/{orderId}");
    const row = await readOrder(id);
    if (!row) throw new ApiError("NOT_FOUND", `Commande ${id} inconnue`);
    return json(toOrder(row));
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiError("INVALID_PARAMETER", "Le corps doit être du JSON", { field: "body" });
  }
  const order = parseOrder(body);
  const hash = await hashOrder(order);

  // Idempotence : même id et même contenu = 200 sans retransmettre, contenu différent = 409
  const existing = await readOrder(order.id);
  if (existing) {
    if (existing.request_hash !== hash) throw new ApiError("CONFLICT", `La commande ${order.id} existe déjà avec un autre contenu`);
    return json(toOrder(existing), 200);
  }

  const base = db();
  const { data: supplier, error: e1 } = await base
    .from("suppliers")
    .select("id, minimum_order_excl_tax, shipping_fee_excl_tax, free_shipping_threshold_excl_tax")
    .eq("id", order.supplierId)
    .maybeSingle();
  failOn(e1);
  if (!supplier) throw new ApiError("INVALID_PARAMETER", `Fournisseur ${order.supplierId} inconnu`, { field: "supplierId" });

  const breweryIds = [...new Set([...order.breweryIds, ...(order.deliveryTo.breweryId ? [order.deliveryTo.breweryId] : [])])];
  if (breweryIds.length) {
    const { data: found, error } = await base.from("breweries").select("id").in("id", breweryIds);
    failOn(error);
    const known = new Set((found ?? []).map((b) => b.id));
    const unknown = breweryIds.find((id) => !known.has(id));
    if (unknown) throw new ApiError("INVALID_PARAMETER", `Brasserie ${unknown} inconnue`, { field: "breweryIds" });
  }

  const { data: rows, error: e2 } = await base
    .from("api_tariffs")
    .select("id, supplier_id, article_id, packaging_id, unit_price_excl_tax, tiers, effective_date, end_date")
    .in("id", order.lines.map((l) => l.tariffId));
  failOn(e2);
  const tariffs = new Map((rows ?? []).map((t: TariffRef) => [t.id, t]));
  const today = new Date().toISOString().slice(0, 10);
  const amounts = checkOrder(order, supplier, tariffs, today);

  const { data: created, error: e3 } = await base.from("orders").insert({
    id: order.id,
    supplier_id: order.supplierId,
    delivery_to_type: order.deliveryTo.type,
    delivery_to_brewery_id: order.deliveryTo.breweryId,
    requested_delivery_date: order.requestedDeliveryDate,
    brewery_ids: order.breweryIds,
    lines: order.lines,
    lines_total_excl_tax: amounts.linesTotal,
    shipping_fee_excl_tax: amounts.shippingFee,
    total_excl_tax: amounts.total,
    request_hash: hash,
  }).select("*").single();
  if (e3?.code === "23505") {
    // Deux envois simultanés du même id : on relit celle qui a gagné
    const again = await readOrder(order.id);
    if (again && again.request_hash === hash) return json(toOrder(again), 200);
    throw new ApiError("CONFLICT", `La commande ${order.id} existe déjà avec un autre contenu`);
  }
  failOn(e3);
  return json(toOrder(created), 201);
}, ["GET", "POST"]);
