import { createFileRoute } from "@tanstack/react-router";

import { normaliseKind, searchAllChats } from "@/lib/chat-search/search.server";
import type { ChatSearchRequest } from "@/lib/chat-search/types";
import { body, errorRef, json } from "@/lib/http.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { requireAdmin } from "@/lib/session.server";

/**
 * «بحث في كل المحادثات» — an admin searches every conversation and every
 * delivered account for an email, a phone, an order code, a word.
 *
 * POST, not GET: the query is often a customer's account or phone, and a URL
 * is written into the platform's request logs and the browser's history; a
 * body is not. Nothing here logs it either — an error is logged by reference
 * and type only. The answer is the admin's alone: `private, no-store`.
 *
 * Rate-limited per admin, so a stuck key or a script cannot turn the search
 * into a way of reading the whole message table.
 */
const SEARCHES_PER_MINUTE = 40;
const HEADERS = { "cache-control": "private, no-store" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_:.-]{1,80}$/;

export function readSearchRequest(input: Record<string, unknown>): ChatSearchRequest | null {
  const q = typeof input["q"] === "string" ? input["q"].trim().slice(0, 120) : "";
  if (!q) return null;
  const request: ChatSearchRequest = { q, kind: normaliseKind(input["kind"]) };
  const from = input["from"];
  const to = input["to"];
  const member = input["member"];
  const order = input["order"];
  const cursor = input["cursor"];
  if (typeof from === "string" && DAY.test(from)) request.from = from;
  if (typeof to === "string" && DAY.test(to)) request.to = to;
  if (typeof member === "string" && ID.test(member)) request.member = member;
  if (typeof order === "string" && ID.test(order)) request.order = order;
  if (typeof cursor === "string" && cursor.length <= 200) request.cursor = cursor;
  const limit = Number(input["limit"]);
  if (Number.isFinite(limit)) request.limit = limit;
  return request;
}

export const Route = createFileRoute("/api/admin/chat-search")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const admin = await requireAdmin(request);
          const limit = await consumeRateLimit(
            request,
            "admin-chat-search",
            SEARCHES_PER_MINUTE,
            60,
            admin.id,
            { anyAddress: true },
          );
          if (!limit.allowed) return rateLimitResponse(limit.retryAfter);

          const input = readSearchRequest(await body<Record<string, unknown>>(request));
          if (!input) {
            return json(
              { results: [], threads: [], nextCursor: null, mode: "index", partial: false },
              { headers: HEADERS },
            );
          }
          const result = await searchAllChats(input);
          return json(result, { headers: HEADERS });
        } catch (error) {
          if (error instanceof Response) return error;
          const ref = errorRef();
          // By reference and type only: an FTS error message can quote the query.
          console.error(
            `[admin-chat-search:error] ref=${ref} type=${error instanceof Error ? error.name : typeof error}`,
          );
          return json(
            { error: "search_failed", message: "تعذّر البحث. حاول مرة أخرى.", ref },
            { status: 500, headers: HEADERS },
          );
        }
      },
    },
  },
});
