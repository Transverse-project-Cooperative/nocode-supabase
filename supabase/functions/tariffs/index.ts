// GET /tariffs : tarifs issus d'un contrat signé (contrat 0.4.0)
import { dateParam, db, failOn, page, paging, serve, updatedSince } from "../_shared/api.ts";
import { toTariff } from "./tariff.ts";

serve(async (url) => {
  const p = paging(url);
  const since = updatedSince(url);
  const effectiveDate = dateParam(url, "effectiveDate") ?? new Date().toISOString().slice(0, 10);
  const supplierId = url.searchParams.get("supplierId");
  const articleId = url.searchParams.get("articleId");

  let q = db().from("api_tariffs").select("*", { count: "exact" }).order("id").range(p.from, p.to);
  if (supplierId) q = q.eq("supplier_id", supplierId);
  if (articleId) q = q.eq("article_id", articleId);
  if (since) {
    // Copie de nuit : tout ce qui a changé, y compris les tarifs terminés
    q = q.gt("updated_at", since);
  } else {
    q = q.lte("effective_date", effectiveDate).or(`end_date.is.null,end_date.gte.${effectiveDate}`);
  }
  const { data, count, error } = await q;
  failOn(error);
  return Response.json(page((data ?? []).map(toTariff), p, count));
});
