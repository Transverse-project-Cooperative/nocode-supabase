// Outils communs aux endpoints du référentiel (contrat d'API 0.4.0).
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

export type ErrorCode = "INVALID_PARAMETER" | "UNAUTHORIZED" | "NOT_FOUND" | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  INVALID_PARAMETER: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
};

const HEADERS = { "Content-Type": "application/json; charset=utf-8" };

export class ApiError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function errorResponse(e: ApiError): Response {
  const body: Record<string, unknown> = { code: e.code, message: e.message };
  if (e.details) body.details = e.details;
  return json(body, STATUS[e.code]);
}

// Comparaison en temps constant, pour ne rien révéler de la clé
function sameKey(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function checkApiKey(req: Request) {
  const expected = Deno.env.get("TECHLEAD_API_KEY");
  const given = req.headers.get("x-api-key");
  if (!expected) throw new ApiError("INTERNAL_ERROR", "Clé API non configurée côté serveur");
  if (!given || !sameKey(given, expected)) throw new ApiError("UNAUTHORIZED", "Clé API absente ou invalide");
}

export interface Paging { page: number; limit: number; from: number; to: number }

function intParam(url: URL, name: string, def: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  if (raw === null) return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError("INVALID_PARAMETER", `${name} doit être un entier entre ${min} et ${max}`, { parameter: name });
  }
  return n;
}

export function paging(url: URL): Paging {
  const page = intParam(url, "page", 1, 1, 1_000_000);
  const limit = intParam(url, "limit", 50, 1, 100);
  const from = (page - 1) * limit;
  return { page, limit, from, to: from + limit - 1 };
}

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function updatedSince(url: URL): string | null {
  const raw = url.searchParams.get("updatedSince");
  if (raw === null) return null;
  if (!DATE_TIME.test(raw) || isNaN(Date.parse(raw))) {
    throw new ApiError("INVALID_PARAMETER", "updatedSince doit être une date ISO 8601 avec fuseau", { parameter: "updatedSince" });
  }
  return new Date(raw).toISOString();
}

export function dateParam(url: URL, name: string): string | null {
  const raw = url.searchParams.get(name);
  if (raw === null) return null;
  if (!DATE.test(raw) || isNaN(Date.parse(raw))) {
    throw new ApiError("INVALID_PARAMETER", `${name} doit être une date AAAA-MM-JJ`, { parameter: name });
  }
  return raw;
}

export function db(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

export function page<T>(data: T[], p: Paging, total: number | null) {
  return { data, pagination: { page: p.page, limit: p.limit, total: total ?? 0 } };
}

export const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

// Point d'entrée commun : GET seulement, clé API, erreurs au format du contrat
export function handle(handler: (url: URL) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      if (req.method !== "GET") throw new ApiError("INVALID_PARAMETER", "Seule la méthode GET est acceptée");
      checkApiKey(req);
      return await handler(new URL(req.url));
    } catch (e) {
      if (e instanceof ApiError) return errorResponse(e);
      console.error(e);
      return errorResponse(new ApiError("INTERNAL_ERROR", "Erreur interne"));
    }
  };
}

export function serve(handler: (url: URL) => Promise<Response>) {
  Deno.serve(handle(handler));
}

export function failOn(error: { message: string } | null) {
  if (error) {
    console.error(error);
    throw new ApiError("INTERNAL_ERROR", "Erreur de lecture de la base");
  }
}
