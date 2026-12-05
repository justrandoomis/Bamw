/**
 * The edge resizer cannot read AVIF: `/cdn-cgi/image/…/banner-0-<hash>.avif`
 * answered 415 «ERROR 9520», and `onerror=redirect` handed every phone the
 * 1920×931, 179 KB original (category page, PageSpeed 2026-12-05).
 *
 * The page now asks the resizer for the AVIF's WebP copy, and `/api/files`
 * answers a copy that is not written yet with the AVIF itself — so the worst
 * case is the picture the shop showed before, never a broken one.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { avifOriginalOfCopy, avifWebpCopyPath, STORED_IMAGE_ACCEPT } from "./avifCopy";
import { isServableFilePath } from "./file-paths";
import { cdnImage } from "./img";
import { buildMediaRequestHeaders } from "./mediaIngest.server";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

afterEach(() => vi.unstubAllEnvs());

describe("the copy path", () => {
  it("is a new key in a folder of its own, in whatever form it was asked", () => {
    expect(avifWebpCopyPath("products/prd_1/banner-0-ab953b6d3344cd5a.avif")).toBe(
      "avif-webp/products/prd_1/banner-0-ab953b6d3344cd5a.webp",
    );
    expect(avifWebpCopyPath("/api/files/products/prd_1/cover-1f0e907a5fa65770.avif")).toBe(
      "/api/files/avif-webp/products/prd_1/cover-1f0e907a5fa65770.webp",
    );
    expect(avifWebpCopyPath("files/products/prd_1/cover-1f0e907a5fa65770.avif")).toBe(
      "files/avif-webp/products/prd_1/cover-1f0e907a5fa65770.webp",
    );
    expect(avifWebpCopyPath("products/prd_1/cover-1f0e907a5fa65770.webp")).toBeNull();
    expect(avifWebpCopyPath("products/../x.avif")).toBeNull();
  });

  it("leads back to the AVIF it stands for, and only from a copy path", () => {
    expect(avifOriginalOfCopy("avif-webp/products/prd_1/banner-0-ab953b6d3344cd5a.webp")).toBe(
      "products/prd_1/banner-0-ab953b6d3344cd5a.avif",
    );
    expect(avifOriginalOfCopy("products/prd_1/banner-0-ab953b6d3344cd5a.webp")).toBeNull();
  });

  it("is a path the file route will look up", () => {
    const copy = avifWebpCopyPath("products/prd_10cbebda7dbd4c45/bannerImages-12-6e4e94333ead112c.avif")!;
    expect(isServableFilePath(copy)).toBe(true);
  });

  it("is outside every folder the file route recovers into or uploads write to", () => {
    /*
      A Worker without the fallback (mid-deploy) recovers a missing
      `products/…` picture by writing the product's remote one under its key.
      The copy folder is not one of those, so the worst an old Worker can do
      there is answer 404.
    */
    const route = source("src/routes/api/files/$.ts");
    const recovery = route.slice(route.indexOf("const isProductMedia"), route.indexOf("if (isProductMedia"));
    expect(recovery).not.toContain("avif-webp");
    expect(recovery).toContain('path.startsWith("products/")');
    expect(source("src/routes/api/upload.ts")).not.toContain("avif-webp");
  });
});

describe("a private file is never reachable through a copy path", () => {
  const PRIVATE = ["chat/thr_x", "wallets/usr_x", "uploads/usr_x", "orders/usr_x", "support/usr_x", "receipts/usr_x", "documents/usr_x"];

  it("has no copy path at all", () => {
    for (const folder of PRIVATE) {
      expect(avifWebpCopyPath(`${folder}/a.avif`)).toBeNull();
      expect(avifWebpCopyPath(`/api/files/${folder}/a.avif`)).toBeNull();
      expect(avifWebpCopyPath(`files/${folder}/a.avif`)).toBeNull();
    }
  });

  it("is not what a copy path leads back to", () => {
    for (const folder of PRIVATE) expect(avifOriginalOfCopy(`avif-webp/${folder}/a.webp`)).toBeNull();
    // Nor through a public-looking folder that is not one of the catalogue's.
    expect(avifOriginalOfCopy("avif-webp/avatars/usr_x/a.webp")).toBeNull();
    expect(avifOriginalOfCopy("avif-webp/products/prd_1/a.webp")).toBe("products/prd_1/a.avif");
  });

  it("is checked again by the route on the file it is about to read", () => {
    const route = source("src/routes/api/files/$.ts");
    expect(route).toContain("PRIVATE_FILE_FOLDER.test(avifOriginal)");
    expect(route.indexOf("PRIVATE_FILE_FOLDER.test(avifOriginal)")).toBeLessThan(
      route.indexOf("readBinaryStream(`files/${avifOriginal}`)"),
    );
  });

  it("is never handed to the resizer as a copy", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/chat/thr_1/a.avif", { width: 480 })).not.toContain("avif-webp");
    expect(cdnImage("/api/files/wallets/usr_1/a.avif", { width: 480 })).not.toContain("/cdn-cgi/");
  });
});

describe("the page", () => {
  it("hands the resizer the copy, never the AVIF", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/banner-0-ab953b6d3344cd5a.avif", { width: 800 })).toBe(
      "/cdn-cgi/image/width=800,quality=60,format=auto,fit=scale-down,onerror=redirect/api/files/avif-webp/products/p1/banner-0-ab953b6d3344cd5a.webp",
    );
  });

  it("still shows the AVIF itself where nothing resizes", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/banner-0-ab953b6d3344cd5a.avif")).toBe(
      "/api/files/products/p1/banner-0-ab953b6d3344cd5a.avif",
    );
  });
});

describe("/api/files", () => {
  const route = source("src/routes/api/files/$.ts");

  it("answers a copy that is not written yet with the AVIF", () => {
    expect(route).toContain("avifOriginalOfCopy(path)");
    expect(route).toContain('"x-avif-copy": "pending"');
  });

  it("decides that before the recovery that would write a stranger's picture under the key", () => {
    expect(route.indexOf("avifOriginalOfCopy(path)")).toBeLessThan(route.indexOf("isProductMedia"));
  });

  it("does not let a browser keep the stand-in for good", () => {
    const branch = route.slice(route.indexOf("avifOriginalOfCopy(path)"), route.indexOf("isProductMedia"));
    expect(branch).not.toContain("immutable");
  });
});

describe("downloads the shop stores", () => {
  it("never ask for AVIF", () => {
    expect(STORED_IMAGE_ACCEPT).not.toMatch(/avif/i);
    expect(buildMediaRequestHeaders("https://assets.nintendo.com/image/upload/x")["Accept"]).toBe(
      STORED_IMAGE_ACCEPT,
    );
  });

  it("an admin's AVIF is turned into WebP in the browser before it is uploaded", () => {
    expect(source("src/components/admin/ImageUploadField.tsx")).toContain(
      "await prepareCatalogueImage(picked)",
    );
    expect(source("src/components/admin/HubFields.tsx")).toContain("prepareCatalogueImage(file)");
  });
});
