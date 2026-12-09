// Contrôle du webhook deliveryUpdated : signature HMAC puis forme de l'événement. Testable sans base.
import { ApiError, fromError } from "../_shared/api.ts";
import { verifySignature } from "../_shared/hmac.ts";

const STATUSES = ["delivered", "partial", "late"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (message: string, field: string) => new ApiError("INVALID_PARAMETER", message, { field });
const text = (v: unknown) => typeof v === "string" && v.trim() !== "";

export function parseDeliveryEvent(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  for (const k of ["deliveryId", "orderId", "supplierId"]) if (!text(b[k])) throw bad(`${k} est obligatoire`, k);
  if (!STATUSES.includes(b.status as string)) throw bad("status doit valoir delivered, partial ou late", "status");
  if (typeof b.occurredAt !== "string" || isNaN(Date.parse(b.occurredAt))) throw bad("occurredAt doit être une date ISO 8601", "occurredAt");
  const expected = b.expectedDate ?? null;
  if (expected !== null && (typeof expected !== "string" || !DATE.test(expected))) throw bad("expectedDate doit être une date AAAA-MM-JJ", "expectedDate");
  const lines = b.lines ?? [];
  if (!Array.isArray(lines)) throw bad("lines doit être une liste", "lines");
  return {
    delivery_id: b.deliveryId as string,
    order_id: b.orderId as string,
    supplier_id: b.supplierId as string,
    status: b.status as string,
    expected_date: expected as string | null,
    occurred_at: new Date(b.occurredAt).toISOString(),
    lines,
  };
}

export async function handleDelivery(req: Request, secret: string | undefined, save: (row: ReturnType<typeof parseDeliveryEvent>) => Promise<void>) {
  try {
    if (req.method !== "POST") throw new ApiError("INVALID_PARAMETER", "Méthode acceptée : POST");
    if (!secret) throw new ApiError("SERVICE_UNAVAILABLE", "Secret du webhook pas encore configuré");
    const raw = await req.text();
    await verifySignature(req, raw, secret);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw bad("Le corps doit être du JSON", "body");
    }
    await save(parseDeliveryEvent(body));
    return new Response(null, { status: 204 });
  } catch (e) {
    return fromError(e);
  }
}
