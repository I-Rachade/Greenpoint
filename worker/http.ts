import type { BackendErrorCode } from "../shared/api";

/** An error the app understands; the code is translated in the UI. */
export class ApiError extends Error {
  constructor(
    public code: BackendErrorCode | "rate_limited" | "not_found" | "bad_request",
    public status = 400,
    /** Seconds until the caller may try again (429 answers): sent as Retry-After and in the body. */
    public retryAfter?: number,
  ) {
    super(code);
  }
}

/** The JSON answer for an ApiError, with Retry-After when the error says how long to wait. */
export function errorResponse(err: ApiError): Response {
  const wait = err.retryAfter && err.retryAfter > 0 ? Math.ceil(err.retryAfter) : undefined;
  const response = json(wait ? { error: err.code, retryAfter: wait } : { error: err.code }, err.status);
  if (wait) response.headers.set("Retry-After", String(wait));
  return response;
}

/** Origins allowed to call the API: the web app and the Android/iOS app (Capacitor). */
const ALLOWED_ORIGINS = ["https://app.poinderecharge.com", "https://localhost", "capacitor://localhost", "http://localhost"];
/** The dev servers (next dev, wrangler dev), only for a Worker that itself runs locally. */
const DEV_ORIGINS = ["http://localhost:3000", "http://localhost:8787"];

export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin");
  const local = ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname);
  if (!origin || !(ALLOWED_ORIGINS.includes(origin) || (local && DEV_ORIGINS.includes(origin)))) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Active-Station",
    "Access-Control-Max-Age": "86400",
    // So the app (another origin inside Capacitor) can read the id a failure is logged under.
    "Access-Control-Expose-Headers": "X-Request-Id",
    Vary: "Origin",
  };
}

/**
 * Longest wait for a call to another service (Google, Didit, Cloudflare Access, Turnstile):
 * a slow outside service must not hold the person's request open.
 */
export const OUTBOUND_TIMEOUT_MS = 10_000;

export function outboundSignal(ms = OUTBOUND_TIMEOUT_MS): AbortSignal {
  return AbortSignal.timeout(ms);
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ApiError("bad_request");
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function uuid(): string {
  return crypto.randomUUID();
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomDigits(n: number): string {
  const bytes = crypto.getRandomValues(new Uint32Array(n));
  return [...bytes].map((b) => String(b % 10)).join("");
}
