// GET /articles : articles, unité de base et conditionnements (contrat 0.4.0)
import { db, failOn, num, page, paging, serve, updatedSince } from "../_shared/api.ts";

serve(async (url) => {
  const p = paging(url);
  const since = updatedSince(url);
  let q = db()
    .from("articles")
    .select("*, packagings(id, label, quantity, barcode)", { count: "exact" })
    .order("id")
    .range(p.from, p.to);
  if (since) q = q.gt("updated_at", since);
  const { data, count, error } = await q;
  failOn(error);
  return Response.json(page((data ?? []).map((a) => ({
    id: a.id,
    label: a.label,
    category: a.category,
    baseUnit: a.base_unit,
    packagings: (a.packagings ?? [])
      .sort((x: { quantity: number }, y: { quantity: number }) => Number(x.quantity) - Number(y.quantity))
      .map((k: { id: string; label: string; quantity: number; barcode: string | null }) => ({
        id: k.id,
        label: k.label,
        quantity: num(k.quantity),
        barcode: k.barcode,
      })),
    supplierId: a.supplier_id,
    updatedAt: a.updated_at,
  })), p, count));
});
