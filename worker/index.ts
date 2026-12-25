import { pruneIpRequests } from "./ip-limits";
import { pruneSecurityEvents } from "./security-log";
import { handleApi, requestId } from "./api";
import { withBackground } from "./background";
import { dropHot } from "./hot-cache";
import { pruneVitals } from "./vitals";
import { recountSilentFreeSlots } from "./devices";
import { runDispatch } from "./drivers";
import type { Env } from "./env";
import { parcelsEnabled } from "./features";
import { corsHeaders } from "./http";
import { handleOcppUpgrade, logOcppAttempt } from "./ocpp";
import { runParcelDeadlines } from "./parcels";
import { clearEndedPositions } from "./reservations";
import { runPartnerDeadlines, runPartnerEvents } from "./partners";
import { runShareTimers } from "./share";
import { runCashAlerts } from "./station-cash";
import { ensureTutrackBridge } from "./tutrack-bridge";
import { handleXingkeCallback } from "./xingke";
import { CASH_DEADLINE_HOUR } from "../shared/station-cash";
import { shortLinkRedirect } from "../shared/charging";

// The Durable Object behind each OCPP charge point's WebSocket (wrangler.jsonc).
export { OcppConnection } from "./ocpp";
// The Durable Object that holds the Tutrack MQTT subscription of the Share trackers.
export { TutrackBridge } from "./tutrack-bridge";

/**
 * OCPP charge points connect here (worker/ocpp.ts): /api/devices/ocpp/<id>, or
 * /api/devices/ocpp/k/<key>/<id> for chargers that cannot send a password.
 */
const OCPP_PATH = /^\/api\/devices\/ocpp\/(?:k\/([^/]+)\/)?([^/]+)\/?$/;

/** The daily cron in wrangler.jsonc. */
const DAILY_CRON = "0 8 * * *";

/** Requests after which partners may have news (parcel or booking changes). */
const PARCEL_CHANGE = /^\/api\/(stations\/[\w-]+\/(parcels|bookings)|parcels|admin\/parcels|partner\/)/;

/**
 * The whole app on Cloudflare: /api/* is answered here (D1 database, R2 images,
 * SMS login), everything else is the static web app from `out/`.
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // A socket's short QR link (shared/charging.ts boxQrUrl): a temporary redirect, so where it
    // leads can change without new stickers.
    if (url.pathname.startsWith("/q/")) {
      const to = shortLinkRedirect(url.pathname.slice(3).replace(/\/$/, ""));
      if (to) return Response.redirect(new URL(to, url).toString(), 302);
    }
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    // A WebSocket for a charge point, not a browser call: no CORS.
    if (url.pathname.startsWith("/api/devices/ocpp")) {
      const ocpp = OCPP_PATH.exec(url.pathname);
      const response = ocpp ? await handleOcppUpgrade(request, env, ocpp[2], ocpp[1]) : new Response("Unknown charge point", { status: 404 });
      ctx.waitUntil(logOcppAttempt(env.DB, request, ocpp?.[2], response.status).catch((err) => console.error("ocpp log", err)));
      return response;
    }

    // The Xingke platform waits 3 seconds for our acknowledgement: card answers follow it.
    if (url.pathname === "/api/devices/xingke") return handleXingkeCallback(request, env, (work) => ctx.waitUntil(work));

    const cors = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const started = Date.now();
    // Notices and e-mails of this request go out after the answer (worker/background.ts).
    const response = await withBackground((work) => ctx.waitUntil(work), () => handleApi(request, env));
    // A change may touch what the station list shows: its short copy is dropped (worker/hot-cache.ts).
    // Dropped before answering, so the reload that follows the change reads fresh data.
    // GET and HEAD read only (uptime monitors often ping /api/health with HEAD).
    const reads = request.method === "GET" || request.method === "HEAD";
    if (!reads && url.pathname !== "/api/vitals") await dropHot();
    // Tell partners right away instead of waiting for the next minute (worker/partners.ts).
    if (!reads && PARCEL_CHANGE.test(url.pathname)) ctx.waitUntil(runPartnerEvents(env));
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
    // How long the request waited on the database and other services (Workers' clock only moves
    // on I/O), for reads only: on a sign-in or a code check the time would tell whether the
    // account exists, which the answers themselves never say.
    if (reads) response.headers.set("Server-Timing", `app;dur=${Date.now() - started}`);
    // The id the Worker logs use; a 500 already carries the one its body names.
    if (!response.headers.has("X-Request-Id")) response.headers.set("X-Request-Id", requestId(request));
    return response;
  },
  /**
   * Crons in wrangler.jsonc: every minute partner webhooks and driver offers
   * (worker/drivers.ts), daily parcel reminders and returns. Nothing runs while
   * its module is switched off; parcels catch up once the module is back on.
   * The minute cron also takes silent sockets out of the free places.
   * The minute cron also runs out Share reservations and keeps the Tutrack bridge running.
   * The minute cron also forgets the positions of reservations that ended (migration 0068).
   * At 10:00 the minute cron also tells the admins which stations did not close their cash.
   */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      parcelsEnabled(env).then(async (on) => {
        if (!on) return;
        if (controller.cron === DAILY_CRON) await runParcelDeadlines(env).then(() => runPartnerDeadlines(env));
        await runPartnerEvents(env);
      }),
    );
    if (controller.cron === DAILY_CRON) ctx.waitUntil(pruneIpRequests(env.DB).catch((err) => console.error("ip limits", err)));
    if (controller.cron === DAILY_CRON) ctx.waitUntil(pruneSecurityEvents(env.DB).catch((err) => console.error("security log", err)));
    if (controller.cron === DAILY_CRON) ctx.waitUntil(pruneVitals(env.DB).catch((err) => console.error("vitals", err)));
    if (controller.cron !== DAILY_CRON) ctx.waitUntil(runDispatch(env).catch((err) => console.error("dispatch", err)));
    if (controller.cron !== DAILY_CRON) ctx.waitUntil(runShareTimers(env).catch((err) => console.error("share timers", err)));
    if (controller.cron !== DAILY_CRON) ctx.waitUntil(ensureTutrackBridge(env).catch((err) => console.error("tutrack bridge", err)));
    if (controller.cron !== DAILY_CRON) ctx.waitUntil(recountSilentFreeSlots(env.DB).catch((err) => console.error("free slots", err)));
    if (controller.cron !== DAILY_CRON) ctx.waitUntil(clearEndedPositions(env.DB).catch((err) => console.error("reservation positions", err)));
    const at = new Date(controller.scheduledTime);
    if (controller.cron !== DAILY_CRON && at.getUTCHours() === CASH_DEADLINE_HOUR && at.getUTCMinutes() === 0) {
      ctx.waitUntil(runCashAlerts(env, at).catch((err) => console.error("cash alerts", err)));
    }
  },
} satisfies ExportedHandler<Env>;
