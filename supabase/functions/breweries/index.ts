// GET /breweries : brasseries adhérentes (contrat 0.4.0)
import { db, failOn, page, paging, serve, updatedSince } from "../_shared/api.ts";

serve(async (url) => {
  const p = paging(url);
  const since = updatedSince(url);
  let q = db().from("breweries").select("*", { count: "exact" }).order("id").range(p.from, p.to);
  if (since) q = q.gt("updated_at", since);
  const { data, count, error } = await q;
  failOn(error);
  return Response.json(page((data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    city: b.city,
    size: b.size,
    active: b.active,
    joinedAt: b.joined_at,
    updatedAt: b.updated_at,
  })), p, count));
});
