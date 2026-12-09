// Contrôle d'une commande Tech Lead (POST /orders, contrat 0.8.0), sans accès à la base : testable seul.
import { ApiError } from "../_shared/api.ts";

export interface OrderLine {
  tariffId: string;
  articleId: string;
  packagingId: string;
  quantity: number;
  unitPriceExclTax: number;
}

export interface OrderRequest {
  id: string;
  supplierId: string;
  deliveryTo: { type: "cooperative" | "brewery"; breweryId: string | null };
  requestedDeliveryDate: string | null;
  breweryIds: string[];
  lines: OrderLine[];
  shippingFeeExclTax: number;
}

export interface SupplierRef {
  id: string;
  minimum_order_excl_tax: number | string | null;
  shipping_fee_excl_tax: number | string | null;
  free_shipping_threshold_excl_tax: number | string | null;
}

export interface TariffRef {
  id: string;
  supplier_id: string;
  article_id: string;
  packaging_id: string;
  unit_price_excl_tax: number | string;
  tiers: { minQuantity: number; unitPriceExclTax: number }[] | null;
  effective_date: string;
  end_date: string | null;
}

const bad = (message: string, field: string) => new ApiError("INVALID_PARAMETER", message, { field });
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && v.length <= 100;
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const round2 = (n: number) => Math.round(n * 100) / 100;
const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.005;

// Forme de la requête : champs obligatoires, types, valeurs permises
export function parseOrder(body: unknown): OrderRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("Le corps doit être un objet JSON", "body");
  const b = body as Record<string, unknown>;
  if (!isText(b.id)) throw bad("id est obligatoire", "id");
  if (!isText(b.supplierId)) throw bad("supplierId est obligatoire", "supplierId");

  const to = b.deliveryTo as Record<string, unknown> | undefined;
  if (!to || typeof to !== "object" || !["cooperative", "brewery"].includes(to.type as string)) {
    throw bad("deliveryTo.type doit valoir cooperative ou brewery", "deliveryTo.type");
  }
  const breweryId = to.breweryId ?? null;
  if (to.type === "brewery" && !isText(breweryId)) throw bad("deliveryTo.breweryId est obligatoire si type=brewery", "deliveryTo.breweryId");
  if (to.type === "cooperative" && breweryId !== null) throw bad("deliveryTo.breweryId doit être null si type=cooperative", "deliveryTo.breweryId");

  const date = b.requestedDeliveryDate ?? null;
  if (date !== null && (typeof date !== "string" || !DATE.test(date) || isNaN(Date.parse(date)))) {
    throw bad("requestedDeliveryDate doit être une date AAAA-MM-JJ", "requestedDeliveryDate");
  }

  const breweryIds = b.breweryIds ?? [];
  if (!Array.isArray(breweryIds) || !breweryIds.every(isText)) throw bad("breweryIds doit être une liste d'identifiants", "breweryIds");

  if (!Array.isArray(b.lines) || b.lines.length === 0) throw bad("lines doit contenir au moins une ligne", "lines");
  const lines = b.lines.map((raw, i): OrderLine => {
    const l = (raw ?? {}) as Record<string, unknown>;
    for (const k of ["tariffId", "articleId", "packagingId"]) if (!isText(l[k])) throw bad(`${k} est obligatoire`, `lines[${i}].${k}`);
    if (!isNumber(l.quantity) || l.quantity <= 0) throw bad("quantity doit être un nombre positif", `lines[${i}].quantity`);
    if (!isNumber(l.unitPriceExclTax) || l.unitPriceExclTax < 0) throw bad("unitPriceExclTax doit être un nombre", `lines[${i}].unitPriceExclTax`);
    return {
      tariffId: l.tariffId as string,
      articleId: l.articleId as string,
      packagingId: l.packagingId as string,
      quantity: l.quantity,
      unitPriceExclTax: l.unitPriceExclTax,
    };
  });
  const ids = lines.map((l) => l.tariffId);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw bad(`Le tarif ${twice} apparaît sur deux lignes : une ligne par tarif`, "lines");

  if (!isNumber(b.shippingFeeExclTax) || b.shippingFeeExclTax < 0) {
    throw bad("shippingFeeExclTax est obligatoire (0 si franco atteint)", "shippingFeeExclTax");
  }

  return {
    id: b.id,
    supplierId: b.supplierId,
    deliveryTo: { type: to.type as "cooperative" | "brewery", breweryId: breweryId as string | null },
    requestedDeliveryDate: date as string | null,
    breweryIds: breweryIds as string[],
    lines,
    shippingFeeExclTax: b.shippingFeeExclTax,
  };
}

// Prix d'un conditionnement pour une quantité : le palier le plus haut atteint, sinon le prix de base
export function priceFor(t: TariffRef, quantity: number): number {
  let price = Number(t.unit_price_excl_tax);
  let best = -Infinity;
  for (const tier of t.tiers ?? []) {
    const min = Number(tier.minQuantity);
    if (quantity >= min && min > best) {
      best = min;
      price = Number(tier.unitPriceExclTax);
    }
  }
  return price;
}

// Frais de port attendus : ceux du fournisseur sous le franco, 0 au-dessus (ou s'il n'en facture pas)
export function expectedShippingFee(s: SupplierRef, linesTotal: number): number {
  const fee = s.shipping_fee_excl_tax === null ? 0 : Number(s.shipping_fee_excl_tax);
  const threshold = s.free_shipping_threshold_excl_tax;
  if (threshold !== null && linesTotal >= Number(threshold)) return 0;
  return fee;
}

// Contrôle de la commande contre le référentiel. Renvoie les montants si tout est bon.
export function checkOrder(o: OrderRequest, s: SupplierRef, tariffs: Map<string, TariffRef>, today: string) {
  o.lines.forEach((l, i) => {
    const t = tariffs.get(l.tariffId);
    const at = `lines[${i}]`;
    if (!t) throw bad(`Tarif ${l.tariffId} inconnu ou non signé`, `${at}.tariffId`);
    if (t.supplier_id !== o.supplierId) throw bad(`Le tarif ${l.tariffId} est celui d'un autre fournisseur`, `${at}.tariffId`);
    if (t.effective_date > today || (t.end_date !== null && t.end_date < today)) {
      throw bad(`Le tarif ${l.tariffId} n'est pas en vigueur`, `${at}.tariffId`);
    }
    if (t.article_id !== l.articleId) throw bad(`L'article ne correspond pas au tarif ${l.tariffId}`, `${at}.articleId`);
    if (t.packaging_id !== l.packagingId) throw bad(`Le conditionnement ne correspond pas au tarif ${l.tariffId}`, `${at}.packagingId`);
    const expected = priceFor(t, l.quantity);
    if (!sameAmount(expected, l.unitPriceExclTax)) {
      throw new ApiError("INVALID_PARAMETER", `Prix attendu pour ${l.quantity} conditionnements : ${expected}`, {
        field: `${at}.unitPriceExclTax`,
        expected,
      });
    }
  });

  const linesTotal = round2(o.lines.reduce((sum, l) => sum + l.quantity * l.unitPriceExclTax, 0));
  const minimum = s.minimum_order_excl_tax === null ? null : Number(s.minimum_order_excl_tax);
  if (minimum !== null && linesTotal < minimum) {
    throw new ApiError("ORDER_BELOW_MINIMUM", `Montant des lignes ${linesTotal} € HT, sous le minimum de ${minimum} € HT`, {
      linesTotalExclTax: linesTotal,
      minimumOrderExclTax: minimum,
    });
  }
  const fee = expectedShippingFee(s, linesTotal);
  if (!sameAmount(fee, o.shippingFeeExclTax)) {
    throw new ApiError("INVALID_PARAMETER", `Frais de port attendus : ${fee} € HT`, { field: "shippingFeeExclTax", expected: fee });
  }
  return { linesTotal, shippingFee: fee, total: round2(linesTotal + fee) };
}

// Empreinte du contenu, pour reconnaître un renvoi identique (200) d'un contenu différent (409)
export async function hashOrder(o: OrderRequest): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(o));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface OrderRow {
  id: string;
  supplier_id: string;
  delivery_to_type: "cooperative" | "brewery";
  delivery_to_brewery_id: string | null;
  requested_delivery_date: string | null;
  brewery_ids: string[];
  lines: OrderLine[];
  shipping_fee_excl_tax: number | string;
  total_excl_tax: number | string;
  status: string;
  received_at: string;
  sent_at: string | null;
}

export function toOrder(r: OrderRow) {
  return {
    id: r.id,
    supplierId: r.supplier_id,
    deliveryTo: { type: r.delivery_to_type, breweryId: r.delivery_to_brewery_id },
    requestedDeliveryDate: r.requested_delivery_date,
    breweryIds: r.brewery_ids,
    lines: r.lines,
    shippingFeeExclTax: Number(r.shipping_fee_excl_tax),
    status: r.status,
    totalExclTax: Number(r.total_excl_tax),
    receivedAt: r.received_at,
    sentAt: r.sent_at,
  };
}
