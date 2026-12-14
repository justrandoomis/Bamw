import { createFileRoute } from "@tanstack/react-router";
import { json, body, guard } from "@/lib/http.server";
import { requireAdmin } from "@/lib/session.server";
import { getStoreSettings, updateStore } from "@/lib/db.server";
import {
  applyKbAction,
  checkDraft,
  countKb,
  parseKbAction,
  readKbList,
  type StoredKbArticle,
} from "@/lib/support/kb-articles";
import { describeMining, readMiningState, runKbMining } from "@/lib/support/kb-mining.server";

/**
 * «إجابات تعلّمها البوت» — the shop's own knowledge-base articles.
 *
 * GET: the list, the counts per state and where the learning job has got to
 * (`?summary=1`: the counts only, for the menu's badge).
 *
 * POST, one action per request, each naming the article(s) it changes:
 * `mine` (learn from the chats now), `create`, `update` (optionally
 * `approve`), `approve`, `reject`, `delete`, `bulk` (`op` + `ids`). Every
 * change is applied inside the store's read-modify-write to the list as it is
 * at that moment — there is no "save the whole list" any more, so a screen
 * opened an hour ago cannot erase what the job or another admin did since.
 */

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly field?: string,
  ) {
    super(code);
  }
}

const newId = () => `kb_admin_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const Route = createFileRoute("/api/admin/knowledge-base")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          await requireAdmin(request);
          const settings = await getStoreSettings();
          const articles = readKbList(settings["kbArticles"]);
          const counts = countKb(articles);
          if (new URL(request.url).searchParams.get("summary") === "1") return json({ counts });
          return json({
            articles,
            counts,
            mining: describeMining(await readMiningState()),
          });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const admin = await requireAdmin(request);
          const data = await body<Record<string, unknown>>(request);

          if (data["action"] === "mine") {
            const result = await runKbMining({ batches: 3 });
            const counts =
              result.counts ?? countKb(readKbList((await getStoreSettings())["kbArticles"]));
            return json({
              ok: true,
              ...result,
              counts,
              mining: describeMining(await readMiningState()),
            });
          }

          const action = parseKbAction(data);
          if ("error" in action) return json({ error: action.error }, { status: 400 });

          // Wording mistakes are refused before anything is read or written.
          if (action.action === "create" || action.action === "update") {
            const checked = checkDraft(action.article);
            if (!checked.ok)
              return json(
                { error: "invalid", message: checked.error, field: checked.field },
                { status: 400 },
              );
          }

          const now = new Date().toISOString();
          const by = String(admin?.name || admin?.id || "admin");
          let list: StoredKbArticle[] = [];
          let touched: string[] = [];
          try {
            await updateStore((doc) => {
              const settings = (doc.settings ?? {}) as Record<string, unknown>;
              const outcome = applyKbAction(readKbList(settings["kbArticles"]), action, {
                now,
                by,
                makeId: newId,
              });
              // Thrown, not returned: the store is then not rewritten at all.
              if (!outcome.ok) throw new Refused(outcome.status, outcome.error, outcome.field);
              list = outcome.list;
              touched = outcome.touched;
              return { ...doc, settings: { ...settings, kbArticles: outcome.list } };
            });
          } catch (error) {
            if (error instanceof Refused)
              return json(
                { error: error.code, ...(error.field ? { field: error.field } : {}) },
                { status: error.status },
              );
            throw error;
          }

          return json({ ok: true, touched, articles: list, counts: countKb(list) });
        }),
    },
  },
});
