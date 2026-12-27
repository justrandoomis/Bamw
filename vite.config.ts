import { execSync } from "node:child_process";

import { defineConfig, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";

function storefrontSheets(): Plugin {
  const sheets: Record<string, string> = {};
  return {
    name: "storefront-sheets",
    apply: "build",
    enforce: "pre",
    writeBundle(_, bundle) {
      if (this.environment.name !== "client") return;
      for (const asset of Object.values(bundle)) {
        if (asset.type === "asset" && /^assets\/(styles|shared)-[\w-]+\.css$/.test(asset.fileName)) {
          sheets["/" + asset.fileName] = typeof asset.source === "string"
            ? asset.source : new TextDecoder().decode(asset.source);
        }
      }
    },
    transform(source, id) {
      if (!id.endsWith("/critical-css.server.ts") || !Object.keys(sheets).length) return;
      return source.replace("/* storefront-sheets */ {}", () => JSON.stringify(sheets));
    },
  };
}

/**
 * Which commit is banan.to running?
 *
 * Until now there was no way to ask. `/api/health` reported the database, the
 * bucket, the catalogue count and the latency — everything except the one fact
 * that tells you whether the code you are looking at is the code that is
 * serving. So «production is serving the reverted version» was something I
 * BELIEVED rather than something I had read, and it was wrong: a second deploy
 * path had already put the newer commit live, about fifty seconds after the
 * push, and nothing anywhere would have said so.
 *
 * Baked in at build time, by whoever does the building:
 *
 *   - `GITHUB_SHA` — a GitHub Actions run;
 *   - `WORKERS_CI_COMMIT_SHA` — a Cloudflare Workers Build;
 *   - `CF_PAGES_COMMIT_SHA` — a Cloudflare Pages build;
 *   - and failing all of those, whatever git says here.
 *
 * That order matters: the CI variable is the truth about what was CHECKED OUT,
 * while git in the working directory can be dirty. The git read is the last
 * resort, and `"unknown"` is honest when even that fails — a build that cannot
 * name its commit should say so, not guess one.
 */
const buildCommit = () => {
  const fromEnv =
    process.env.GITHUB_SHA ||
    process.env.WORKERS_CI_COMMIT_SHA ||
    process.env.CF_PAGES_COMMIT_SHA;
  if (fromEnv) return fromEnv.trim().slice(0, 40);
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .trim()
      .slice(0, 40);
  } catch {
    return "unknown";
  }
};

export default defineConfig({
  plugins: [
    storefrontSheets(),
    tsconfigPaths(),
    tailwindcss(),
    tanstackStart(),
    react(),
  ],
  define: {
    "import.meta.env.VITE_BUILD_COMMIT": JSON.stringify(buildCommit()),
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  environments: {
    client: {
      build: {
        rollupOptions: {
          output: {
            // Keep independent vendor groups stable. Let Rolldown preserve
            // dependency order for the rest. Merging unrelated small chunks
            // created cycles in both Motion and Radix during browser startup.
            chunkFileNames: (chunk) =>
              chunk.name.startsWith("shared")
                ? "assets/shared-[hash].js"
                : "assets/[name]-[hash].js",
            assetFileNames: (asset) =>
              asset.names.some((name) => name.startsWith("shared"))
                ? "assets/shared-[hash][extname]"
                : "assets/[name]-[hash][extname]",
            codeSplitting: {
              groups: [
                // buildTransform reads transformPropOrder.length during module
                // evaluation. Keep its dependencies out of the shared chunk
                // merger so a circular import cannot stop client startup.
                {
                  name: "motion-core",
                  test: /node_modules[\\/](motion-dom|motion-utils)[\\/]/,
                  priority: 3,
                },
                /*
                  zustand on its own, ahead of the merging below. Every store
                  in the shop calls it the moment its file runs (`create`,
                  `persist`), so its code must be defined before any store's.
                  Merged into a shared chunk, it sat in a circle of chunks
                  that import one another, and on 2026-12-05 a few lines'
                  change elsewhere let the cart's store run first: «ie is not
                  a function» on the first script, and no page in the shop
                  came to life, with every test and the type check green.
                  zustand imports nothing of ours, so a chunk of its own can
                  never be part of such a circle. About 3 KB.
                */
                {
                  name: "shared-zustand",
                  test: /node_modules[\\/]zustand[\\/]/,
                  priority: 2,
                },
                /*
                  The icons on their own too, for the same reason. A file that
                  lists its icons when it runs (the bottom bar's
                  `{ icon: User }` items) reads them at that moment; on
                  2026-12-05 the square-picture change put \`User\` in a chunk
                  that the bottom bar's chunk imported in a circle, the bar's
                  list held \`undefined\`, and the home page, catalogue, search
                  and bundles crashed (React #130). lucide-react imports only
                  React, so its chunk can never be in such a circle.
                */
                {
                  name: "shared-icons",
                  test: /node_modules[\\/]lucide-react[\\/]/,
                  priority: 2,
                },
                /*
                  The pop-up positioning code (Radix popper + floating-ui) on
                  its own as well. On 2026-12-15 the merge below packed it with
                  src/lib/bundles.ts, which the price helpers every page loads
                  import, so ~12 KB gzip of pop-up code reached every page.
                  These packages import only React and each other, so like the
                  icons their chunk can never sit in a circle of ours.
                */
                {
                  name: "shared-popper",
                  test: /node_modules[\\/](@floating-ui|@radix-ui[\\/]react-(popper|collection|use-size|direction))[\\/]/,
                  priority: 2,
                },
                // Keep each framework together with its own small helpers.
                // Both are used on the very first screen, including deep links.
                {
                  name: "shared-query",
                  test: /node_modules[\\/]@tanstack[\\/](react-query|query-core)[\\/]/,
                  priority: 2,
                },
                {
                  name: "shared-router",
                  test: /node_modules[\\/]@tanstack[\\/](react-router|router-core|history|react-store|store)[\\/]/,
                  priority: 2,
                },
                // Pure, already eager catalogue helpers shared by the header,
                // listings and details. Leave page components and lazy imports
                // to the bundler so a visit doesn't fetch unrelated screens.
                {
                  name: "shared-catalogue",
                  test: /src[\\/]lib[\\/](img|productPricing|purchasable|listingOrder|nintendoImages|imagePreloader|catalog-cache|exchange-rate|banana-price|pageTitle|maintenance)\.ts$/,
                },
              ],
            },
          },
        },
      },
    },
  },
});
