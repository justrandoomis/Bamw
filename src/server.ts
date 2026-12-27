import { PUBLIC_SERVICES_IMAGES } from "./config/publicAssets";
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { ChatRealtimeDO } from "./lib/chat-realtime.server";
import { withCriticalCss } from "./lib/critical-css.server";
import { publishEnv } from "./lib/env.server";
import { handleQueueBatch, type CloudflareMessageBatch } from "./lib/queue-consumer.server";
import { rejectCrossSiteMutation, withSecurityHeaders } from "./lib/security.server";
import {
  processAutoScheduledTasks,
  processBotTrading,
  processDigitalDeliveryMaintenance,
  processReleaseAlerts,
  processExpiredBotThreads,
  processHeldReferralRewards,
  processDueContests,
} from "./lib/scheduled-jobs.server";

// Cloudflare binds existing Durable Object instances to this exact named export.
export { ChatRealtimeDO };

const fetchHandler = createStartHandler(defaultStreamHandler);

/*
  Build output under /assets/ is named by its content hash, so a given URL's
  bytes never change: a returning visitor (or the next page) can keep it for a
  year without asking. The assets binding answers `max-age=0, must-revalidate`
  for everything, which cost a revalidation round trip per script, stylesheet
  and font — 50-odd on the home page — on every visit. Other static files keep
  their names across deploys and keep the binding's header.
*/
function withAssetCaching(pathname: string, response: Response): Response {
  if (!pathname.startsWith("/assets/") || response.status !== 200) return response;
  const headers = new Headers(response.headers);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: any, ctx: any): Promise<Response> {
    publishEnv(env);

    if (env?.ASSETS && typeof env.ASSETS.fetch === "function") {
      try {
        const pathname = new URL(request.url).pathname;
        /*
          An API path is never a static asset, whatever it ends in.

          The extension test below matches `/api/files/covers/foo.webp`, so
          every public product image was sent to the assets binding first, 404'd
          there, and only then reached the route that serves it — one wasted
          fetch on the busiest path in the shop (479 requests in a six-hour
          sample, against 55 for everything under /assets).
        */
        const isStaticAsset =
          !pathname.startsWith("/api/") &&
          (pathname.startsWith("/assets/") ||
            pathname.startsWith("/illustrations/") ||
            pathname.startsWith("/textures/") ||
            pathname.startsWith("/templates/") ||
            pathname === "/favicon.ico" ||
            pathname === "/robots.txt" ||
            pathname === "/sw.js" ||
            pathname === "/manifest.webmanifest" ||
            pathname === "/latest.rss" ||
            /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|json|woff2?|ttf|eot|wasm|map|txt)$/i.test(
              pathname,
            ));

        if (isStaticAsset) {
          // Old push clients and saved image paths still request the original icon.
          const assetRequest = pathname === "/favicon.png" || pathname === "/favicon.ico"
            ? new Request(new URL("/favicon.webp", request.url), request)
            : request;
          const assetResponse = await env.ASSETS.fetch(assetRequest);
          if (assetResponse.status < 400) return withAssetCaching(pathname, assetResponse);
        }
      } catch (error) {
        console.warn("[worker:assets_fetch_error]", error);
      }
    }

    /*
      Cookie-signed /api writes refuse other sites. The session cookie is
      SameSite=None in production, so without this any page on the web could
      post to /api as a signed-in member (an order, a wallet move, a password).
      This guard was here before and was lost in the f2445eb refactor; it lets
      through requests that carry no browser Origin (webhooks, workflows) and
      the few cross-site posts listed in security.server.ts.
    */
    const crossSite = rejectCrossSiteMutation(request);
    if (crossSite) return withSecurityHeaders(crossSite, new URL(request.url));

    try {
      // Temporary single-object recovery. Accept only the pre-authorized
      // original image, and never replace a file uploaded by the merchant.
      if (request.method === "PUT" && new URL(request.url).pathname === "/api/restore-payment-image") {
        const url = new URL(request.url);
        const done = (status: number) => withSecurityHeaders(
          new Response(null, { status, headers: { "cache-control": "no-store" } }), url,
        );
        const fingerprint = async (bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
            b => b.toString(16).padStart(2, "0")).join("");
        const bearer = request.headers.get("authorization") ?? "";
        if (url.origin !== "https://banan.to" || env.APP_ENV !== "production" ||
            Date.now() >= Date.UTC(2026, 11, 27, 18, 0) || !/^Bearer [0-9a-f]{64}$/.test(bearer) ||
            await fingerprint(new TextEncoder().encode(bearer.slice(7))) !== "27676e32aafe05ffa4cb75c81ae43e0c2601a4351cb904760d14b1d6385be40f")
          return done(403);
        if (request.headers.get("content-length") !== "90458" || request.headers.get("content-type") !== "image/jpeg")
          return done(400);
        const bytes = await request.arrayBuffer();
        if (await fingerprint(bytes) !== "3d71eb1901c7b6f50b7b3bf2ef045d76dd0709bc2b3a16324dc4d645807c53a9") return done(422);
        const { getStoreSettings } = await import("./lib/db.server");
        const configured = String((await getStoreSettings()).rafidainQR ?? "");
        if (!/^\/api\/files\/wallets\/f_[a-f0-9]{16}\.png$/.test(configured) ||
            await fingerprint(new TextEncoder().encode(configured)) !== "a8a31285fa7e01c374f289bd2e780578bf121749bb196722c0531f9a4d1c558b")
          return done(409);
        const object = await env.BANANTO_PRIVATE_BUCKET.put(configured.slice("/api/".length), bytes, {
          onlyIf: { etagDoesNotMatch: "*" },
          httpMetadata: { contentType: "image/jpeg", cacheControl: "private, no-store" },
        });
        return done(object ? 201 : 412);
      }
      /*
        The Cloudflare bindings ride on the request context — `publishEnv(env)`
        downstream is what makes D1, R2 and the queue reachable. The handler
        types `context` as the framework's registered request context, and this
        app registers none, so the parameter types as `{ nonce?: string }`
        only. The value is right and the runtime contract is real; the cast
        says so rather than pretending the bindings are optional.
      */
      const started = Date.now();
      let response = await fetchHandler(request, {
        context: { env, ctx } as unknown as { nonce?: string },
      });
      /*
        A server-drawn page carries the CSS its first screen needs, and the
        full stylesheet loads without holding the paint (critical-css.ts). The
        page is read whole for that: the render has finished before its first
        byte leaves (measured: first byte and last byte within a millisecond),
        so nothing that used to stream early is held back. Any fault sends
        the page as it was drawn, and the variable CRITICAL_CSS=off (set in
        the dashboard, no deploy) turns it off.
      */
      const rendered = Date.now();
      if (env?.CRITICAL_CSS !== "off") {
        try {
          response = await withCriticalCss(request, response, env?.ASSETS, {
            /*
              The app's scripts wait until the page's main picture is drawn
              (hero-first.ts); HERO_FIRST=off (dashboard, no deploy) sends
              them from the HTML at once, as before.
            */
            holdScriptsForHero: env?.HERO_FIRST !== "off",
          });
        } catch (error) {
          console.warn("critical css: page sent unchanged", error);
        }
      }
      /*
        Every page and every API answer leaves with the shop's security
        headers. `withSecurityHeaders` was written for exactly this and never
        called, so banan.to sent none of them. A fault in the headers must
        never cost the member the page: the answer goes out as it was.
      */
      if (request.method === "GET" && new URL(request.url).pathname === "/" && response.status === 200) {
        const headers = new Headers(response.headers);
        // Cloudflare may reuse these hints across query strings. Only hint static public art.
        if (headers.get("content-type")?.startsWith("text/html")) {
          headers.append("Link", "<" + PUBLIC_SERVICES_IMAGES.hangBanner + ">; rel=preload; as=image; fetchpriority=high");
        }
        headers.append("Server-Timing", "render;dur=" + (rendered - started) + ", css;dur=" + (Date.now() - rendered));
        response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
      try {
        return withSecurityHeaders(response, new URL(request.url));
      } catch (error) {
        console.warn("[worker:security_headers_error]", error);
        return response;
      }
    } catch (error: any) {
      console.error("[worker:fetch_error]", error?.stack || error);
      return new Response("Internal Server Error", {
        status: 500,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
  },

  async queue(batch: CloudflareMessageBatch, env: any) {
    await handleQueueBatch(batch, env);
  },

  /**
   * Two schedules, and until now the handler could not tell them apart.
   *
   * `wrangler.jsonc` registers a minute trigger and a half-hour one, and this
   * took `_event` — ignored — so every task ran on both. The half-hourly
   * trigger was decoration, and the note above
   * `processDigitalDeliveryMaintenance` ("keep this separate ... so the
   * one-hour delivery deadline does not make every heavier scheduled scan run
   * once per minute") described an intention the code did not carry out.
   *
   * Cloudflare's record of what that cost: over six hours the minute firing
   * ended **`exceededCpu` 119 times** against 15 that finished. An isolate
   * killed for exceeding CPU takes the requests sharing it with it, which is
   * why `/api/data` and the catalogue import were being answered 503 by a shop
   * whose own code was fine.
   *
   * What runs every minute is what a minute means something to: the chat
   * queue's five-minute reminders, the one-hour delivery deadline, and the
   * market bots, whose cadence is a commercial decision and not mine to
   * change. What moves to the half hour is the work whose deadline is a day —
   * and `processReleaseAlerts` above all, because it is the one that still
   * reads the whole catalogue, and it now does so twice an hour instead of
   * sixty times.
   *
   * Cron delivery is at-least-once and every task below is idempotent, so a
   * doubled firing is not a doubled payout — see the notes on each.
   */
  async scheduled(event: any, env: any) {
    publishEnv(env);
    const cron = String(event?.cron ?? "");
    /*
      An unrecognised cron runs the minute work rather than nothing. A
      schedule added later and forgotten here should be too eager, not silent.
    */
    const halfHourly = cron.startsWith("*/30");
    /*
      Repairs and slow sweeps on the minute trigger run on every fifteenth
      minute only. Every minute they re-read the same orders, threads and
      reviews and changed nothing — about 3 million D1 row reads a day of the
      ~23 million that pushed the shop past the free plan's 5 million on
      2026-12-04. What a minute means something to (chat reminders, the
      delivery deadline, the market bots, contests) still runs every minute.
    */
    const firedAt = new Date(Number(event?.scheduledTime) || Date.now());
    const slowSweeps = firedAt.getUTCMinutes() % 15 === 0;

    const tasks: Promise<unknown>[] = halfHourly
      ? [
          processReleaseAlerts(),
          processHeldReferralRewards(),
          // Sweep the assistant's expired conversations. Bounded per run, and
          // it judges each row with the same function the UI filters by.
          processExpiredBotThreads(),
        ]
      : [
          processAutoScheduledTasks({ slowSweeps }),
          processDigitalDeliveryMaintenance(undefined, { slowSweeps }),
          processBotTrading(),
          // A contest past its end is drawn within the minute; nothing due is one indexed read.
          processDueContests(),
        ];

    // Release 2026-12-27 only. The native batch is atomic, guarded by a
    // one-time receipt, and runs outside all customer and admin requests.
    if (env.APP_ENV === "production" && env.bananto?.batch && cron === "* * * * *" &&
        firedAt.getTime() < Date.UTC(2026, 11, 28)) {
      tasks.push(import("./lib/restore-eshop.server").then(async ({ correctEshopDescription }) => {
        await correctEshopDescription();
      }));
    }
    const results = await Promise.allSettled(tasks);
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("[worker:scheduled_error]", cron, result.reason);
      }
    }
  },
};
