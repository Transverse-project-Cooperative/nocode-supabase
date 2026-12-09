// GET /suppliers : fournisseurs retenus (contrat 0.8.0)
import { db, failOn, num, page, paging, serve, updatedSince } from "../_shared/api.ts";

serve(async (url) => {
  const p = paging(url);
  const since = updatedSince(url);
  let q = db().from("suppliers").select("*", { count: "exact" }).order("id").range(p.from, p.to);
  if (since) q = q.gt("updated_at", since);
  const { data, count, error } = await q;
  failOn(error);
  return Response.json(page((data ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    categories: s.categories,
    freeShippingThresholdExclTax: num(s.free_shipping_threshold_excl_tax),
    shippingFeeExclTax: num(s.shipping_fee_excl_tax),
    minimumOrderExclTax: num(s.minimum_order_excl_tax),
    deliveryLeadTimeDays: s.delivery_lead_time_days,
    paymentTerms: s.payment_terms ?? undefined,
    updatedAt: s.updated_at,
  })), p, count));
});
