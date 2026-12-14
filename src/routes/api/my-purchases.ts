import { createFileRoute } from "@tanstack/react-router";

import { body, guard, json } from "@/lib/http.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { requireUser } from "@/lib/session.server";
import { listMemberPurchases, PurchaseNotFound, readPurchaseAccount } from "@/lib/purchases.server";

/**
 * «مشترياتي» — the signed-in member's purchased items.
 *
 * GET  ?before=<cursor>&limit=<n>  → a page of items, newest first. Only the
 *      member's own orders, and no account data in it: only `hasAccountData`.
 * POST { action: "account", orderId, itemId } → the account data handed over
 *      for that one line, read from its order conversation, for its owner.
 */
export const Route = createFileRoute("/api/my-purchases")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const user = await requireUser(request);
          const url = new URL(request.url);
          const page = await listMemberPurchases(user.id, {
            before: url.searchParams.get("before"),
            limit: Number(url.searchParams.get("limit")) || undefined,
          });
          return json(page);
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const user = await requireUser(request);
          const data = await body<{ action?: string; orderId?: string; itemId?: string }>(request);
          if (data.action !== "account") return json({ error: "unknown_action" }, { status: 400 });
          const throttle = await consumeRateLimit(
            request,
            "purchase-account",
            30,
            60 * 60,
            user.id,
          );
          if (!throttle.allowed) return rateLimitResponse(throttle.retryAfter);
          try {
            const account = await readPurchaseAccount(
              user.id,
              String(data.orderId ?? "").slice(0, 120),
              String(data.itemId ?? "").slice(0, 120),
            );
            return json(account);
          } catch (error) {
            if (error instanceof PurchaseNotFound) {
              return json({ error: "not_found" }, { status: 404 });
            }
            throw error;
          }
        }),
    },
  },
});
