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
  it("sits beside the AVIF under a name no stored file has", () => {
    expect(avifWebpCopyPath("products/prd_1/banner-0-ab953b6d3344cd5a.avif")).toBe(
      "products/prd_1/banner-0-ab953b6d3344cd5a-avif.webp",
    );
    expect(avifWebpCopyPath("/api/files/products/prd_1/cover-1f0e907a5fa65770.avif")).toBe(
      "/api/files/products/prd_1/cover-1f0e907a5fa65770-avif.webp",
    );
    expect(avifWebpCopyPath("products/prd_1/cover-1f0e907a5fa65770.webp")).toBeNull();
  });

  it("leads back to the AVIF it stands for, and only from a copy path", () => {
    expect(avifOriginalOfCopy("products/prd_1/banner-0-ab953b6d3344cd5a-avif.webp")).toBe(
      "products/prd_1/banner-0-ab953b6d3344cd5a.avif",
    );
    // Stored names end in a hex hash, so an ordinary WebP is never taken for a copy.
    expect(avifOriginalOfCopy("products/prd_1/banner-0-ab953b6d3344cd5a.webp")).toBeNull();
  });

  it("is a path the file route will look up", () => {
    const copy = avifWebpCopyPath("products/prd_10cbebda7dbd4c45/bannerImages-12-6e4e94333ead112c.avif")!;
    expect(isServableFilePath(copy)).toBe(true);
  });
});

describe("the page", () => {
  it("hands the resizer the copy, never the AVIF", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/banner-0-ab953b6d3344cd5a.avif", { width: 800 })).toBe(
      "/cdn-cgi/image/width=800,quality=82,format=auto,fit=scale-down,onerror=redirect/api/files/products/p1/banner-0-ab953b6d3344cd5a-avif.webp",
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
