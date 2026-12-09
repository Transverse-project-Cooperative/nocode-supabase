// Signature des webhooks (contrat 0.8.0) : X-Signature = "sha256=" + HMAC-SHA256(secret, X-Timestamp + "." + corps brut)
import { ApiError, sameKey } from "./api.ts";

export const MAX_AGE_SECONDS = 300;

export async function sign(secret: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
  return "sha256=" + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Refuse (401) une signature absente ou fausse, ou un horodatage à plus de 5 minutes de l'heure du serveur
export async function verifySignature(req: Request, body: string, secret: string, now = Date.now()) {
  const signature = req.headers.get("x-signature");
  const timestamp = req.headers.get("x-timestamp");
  if (!signature || !timestamp || !/^\d+$/.test(timestamp)) {
    throw new ApiError("UNAUTHORIZED", "En-têtes X-Signature et X-Timestamp obligatoires");
  }
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) {
    throw new ApiError("UNAUTHORIZED", "Horodatage de plus de 5 minutes");
  }
  if (!sameKey(signature, await sign(secret, timestamp, body))) {
    throw new ApiError("UNAUTHORIZED", "Signature invalide");
  }
}
