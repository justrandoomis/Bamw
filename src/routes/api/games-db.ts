import { createFileRoute } from "@tanstack/react-router";

import { gamesDbSearchString, parseGamesDbQuery } from "@/lib/games-db";
import { cachedJson, listGamesDb } from "@/lib/games-db.server";
import { guard } from "@/lib/http.server";
import { translateGameWord } from "@/lib/search/names";

/**
 * The games database, a page at a time:
 *
 *   GET /api/games-db?q=&platform=switch1|switch2&genre=&page=&sort=new|az
 *
 * Public and identical for every visitor, so it is answered from the edge
 * cache (an hour), keyed on the load's revision and the validated filters —
 * a finished load is never answered from what was cached while it ran. An
 * answer from before the loader has run (`ready: false`) is never cached.
 */
export const Route = createFileRoute("/api/games-db")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          /*
            The fuller dictionary — every spelling names.ts knows, and the
            abbreviations — on the server only: the pages build the same query
            string without it, and only `q` is in the cache key.
          */
          const query = parseGamesDbQuery(new URL(request.url).searchParams, translateGameWord);
          return cachedJson(request, `list?${gamesDbSearchString(query)}`, async () => {
            const body = await listGamesDb(query);
            return { body, cacheable: body.ready };
          });
        }, "api:games-db"),
    },
  },
});
