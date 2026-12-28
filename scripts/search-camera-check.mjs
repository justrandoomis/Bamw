/* global document, innerWidth, DataTransfer, ClipboardEvent, Image, localStorage, sessionStorage, history, location */
/** Local, read-only browser acceptance check. See docs/search-acceptance.md. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import sharp from "sharp";

const arg = process.argv.indexOf("--base");
const base = new URL(arg < 0 ? "http://127.0.0.1:3177" : process.argv[arg + 1]);
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname), "Requires a local Vite server");
const dir = ".data/search-cover/fixtures/";
const name = "customer_private_capture_86.png";
const file = async (n) => ({
  name,
  mimeType: "image/png",
  buffer: await readFile(dir + n + ".png"),
});
const sample = await file("0");
const square = await file("square-0");
const publicIndex = JSON.parse(await readFile(dir + "index.json", "utf8"));
const hash = publicIndex.entries.find(([id, role]) => id === "cover-0" && role === 1)[2];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const widths = process.env.SEARCH_WIDTHS?.split(",").map(Number) ?? [360, 390, 1280];
try {
  for (const width of widths) {
    const mobile = width < 600;
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 820 : 920 },
      isMobile: mobile,
      hasTouch: mobile,
      permissions: [],
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(40000);
    const errors = [],
      sends = [],
      requests = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 140)));
    page.on("request", (req) => {
      requests.push(req.url());
      if (req.postData() || req.method() !== "GET") sends.push([req.url(), req.postData() || ""]);
    });
    let outage = "",
      changed = false;
    await page.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname.startsWith("/covers/")) {
        const filename = url.pathname.split("/").pop();
        if (/^(square-)?\d+\.png$/.test(filename))
          return route.fulfill({ path: dir + filename, contentType: "image/png" });
      }
      if (url.pathname === "/api/search-covers" && outage) {
        if (outage === "network") return route.abort("internetdisconnected");
        return route.fulfill({ json: { ...publicIndex, algorithm: 99 } });
      }
      if (url.pathname === "/api/product" && changed) {
        const res = await route.fetch();
        const json = await res.json();
        const product = json.product ?? json;
        for (const type of product.types ?? []) if (type.id === "on") type.price = 19000;
        return route.fulfill({ response: res, json });
      }
      return route.continue();
    });
    try {
      await page.goto(new URL("/search?q=Mario", base).href, {
        waitUntil: "domcontentloaded",
        timeout: 90000,
      });
      const links = page.locator('a[href^="/product/"]');
      const open = page.getByRole("button", { name: "البحث بصورة الغلاف" });
      const dialog = page.locator("dialog[open]");
      const gallery = dialog.locator("input[type=file]").first();
      const apply = dialog.getByRole("button", { name: "ابحث بهذا الغلاف" });
      const box = page.getByRole("searchbox");
      const indexRequests = () => requests.filter((url) => url.includes("/api/search-covers"));
      const align = async () =>
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
          "horizontal overflow",
        );
      const count = async (expected) => {
        await page.waitForFunction(
          (n) => document.querySelectorAll('a[href^="/product/"]').length === n,
          expected,
        );
      };
      const submitPhoto = async (input) => {
        const start = performance.now();
        await open.click();
        await gallery.setInputFiles(input);
        await apply.click();
        await dialog.waitFor({ state: "hidden" });
        await count(2);
        return Math.round(performance.now() - start);
      };
      await links.first().waitFor({ timeout: 90000 });
      assert.equal(await page.locator('input[type="search"]').count(), 1);
      assert(!requests.some((u) => /search-covers|CoverDialog|cover\.worker/.test(u)));
      await box.fill("");
      await page.getByText("ابحث في المتجر", { exact: true }).waitFor();
      const cold = await submitPhoto(sample);
      assert.equal(indexRequests().length, 1);
      await page.getByText("اختَر النسخة", { exact: true }).waitFor();
      assert.deepEqual((await links.evaluateAll((rows) => rows.map((a) => a.pathname))).sort(), [
        "/product/cover-0",
        "/product/cover-twin",
      ]);
      const warm = await submitPhoto(sample);
      assert.equal(indexRequests().length, 2);
      await align();
      await box.fill("سويتش ٢ حساب أونلاين");
      await page.setViewportSize({ width, height: mobile ? 455 : 760 });
      await count(1);
      await align();
      const target = links.first();
      assert.match(await target.getAttribute("href"), /cover-twin\?offer=/);
      assert.match(await target.innerText(), /18,?000/);
      await page.setViewportSize({ width, height: mobile ? 820 : 920 });
      await page.screenshot({ path: "../search-results-" + width + ".png" });
      await target.click();
      await page.waitForURL("**/product/**");
      const buy = page.locator("#hero-buy-button");
      await buy.waitFor({ timeout: 50000 });
      await buy.click();
      await page
        .getByText(/Online|أونلاين|اونلاين/)
        .last()
        .waitFor();
      await page.waitForTimeout(450);
      await page.screenshot({ path: "../search-offer-" + width + ".png" });
      await page.goBack();
      await count(1);
      await page.getByRole("button", { name: "مسح الصورة" }).waitFor();
      if (width === widths[0]) {
        changed = true;
        await links.first().click();
        await page.locator('[data-search-offer="changed"]').waitFor();
        changed = false;
        await page.goBack();
        await count(1);
      }
      await page.getByRole("button", { name: "مسح الصورة" }).click();
      await page.getByRole("button", { name: "مسح الصورة" }).waitFor({ state: "hidden" });
      assert.equal(await box.inputValue(), "سويتش ٢ حساب أونلاين");
      await box.fill("");
      await page.getByText("ابحث في المتجر", { exact: true }).waitFor();
      await open.click();
      await dialog.getByText("صوّر الغلاف", { exact: true }).click();
      await dialog.getByText(/تعذّر تشغيل الكاميرا/).waitFor();
      await gallery.setInputFiles({ name, mimeType: "image/png", buffer: Buffer.from("bad data") });
      await dialog.getByText(/اختر صورة سليمة/).waitFor();
      const uniform = await sharp({
        create: { width: 250, height: 250, channels: 3, background: "#777" },
      })
        .png()
        .toBuffer();
      await gallery.setInputFiles({ ...sample, buffer: uniform });
      await apply.click();
      await dialog.getByText(/حدّد الغلاف وحده/).waitFor();
      // Dispatch two changes before the first decoder has a chance to finish.
      await gallery.evaluate(
        (input, values) => {
          for (const b64 of values) {
            const data = new DataTransfer();
            data.items.add(
              new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "user.png", {
                type: "image/png",
              }),
            );
            input.files = data.files;
            input.dispatchEvent(new Event("change", { bubbles: true }));
          }
        },
        [(await file("3")).buffer.toString("base64"), square.buffer.toString("base64")],
      );
      const canvas = dialog.locator("canvas");
      await page.waitForFunction(
        () => document.querySelector("dialog[open] canvas")?.height === 360,
      );
      await canvas.focus();
      await canvas.press("ArrowLeft");
      await dialog.getByRole("button", { name: "تدوير" }).click();
      await dialog.getByRole("button", { name: "إعادة ضبط القص" }).click();
      await align();
      await page.screenshot({ path: "../search-crop-" + width + ".png" });
      await apply.click();
      await dialog.waitFor({ state: "hidden" });
      await count(2);
      assert.match(await links.first().getAttribute("href"), /cover-(0|twin)/);
      if (width === widths[0]) {
        await open.click();
        await dialog.waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("aria-label") === "البحث بصورة الغلاف",
        );
        outage = "network";
        await open.click();
        const retry = dialog.getByText("إعادة المحاولة", { exact: true });
        await retry.waitFor();
        outage = "corrupt";
        const response = page.waitForResponse(
          (r) => r.url().endsWith("/api/search-covers") && r.status() === 200,
        );
        await retry.click();
        await response;
        await retry.waitFor();
        outage = "";
        await retry.click();
        await page.evaluate((b64) => {
          const dt = new DataTransfer();
          dt.items.add(
            new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "clip.png", {
              type: "image/png",
            }),
          );
          document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt }));
        }, sample.buffer.toString("base64"));
        await apply.click();
        await dialog.waitFor({ state: "hidden" });
        // Independent Canvas decode of a public, lossless fixture vs Node Sharp.
        const parity = await page.evaluate(async () => {
          const { fingerprint } = await import("/src/lib/search/cover.ts");
          const img = new Image();
          img.src = "/covers/square-0.png";
          await img.decode();
          const c = document.createElement("canvas");
          c.width = 320;
          c.height = 320;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          return fingerprint(ctx.getImageData(0, 0, 320, 320).data, 320, 320);
        });
        assert.equal(parity, hash);
      }
      if (width === widths[0]) {
        await page.goto(new URL("/", base).href, { waitUntil: "domcontentloaded", timeout: 90000 });
        // The header HTML arrives before its input event handlers hydrate.
        await page.locator("header").getByText(/^ar$/i).waitFor({timeout:90000});
        const header = page.getByRole("combobox");
        await header.click();
        await header.fill("سويتش ٢ حساب أونلاين");
        await page.getByRole("option").first().waitFor();
        await align();
        await page.screenshot({ path: "../search-header-" + width + ".png" });
        assert.match(await page.getByRole("option").first().innerText(), /18,?000/);
        await open.click();
        await gallery.setInputFiles(sample);
        await apply.click();
        await page.waitForURL("**/search?**");
        await count(1);
        await page.getByRole("button", { name: "مسح الصورة" }).waitFor();
        assert.match(await links.first().getAttribute("href"), /cover-twin\?offer=/);
      }
      const saved = await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, history.state, location.href]),
      );
      for (const value of [saved, JSON.stringify(sends), JSON.stringify(requests)]) {
        for (const secret of [
          name,
          hash,
          sample.buffer.toString("base64").slice(0, 100),
          square.buffer.toString("base64").slice(0, 100),
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAU",
        ]) {
          assert(!value.includes(secret), "private image content escaped");
        }
      }
      assert(
        !requests.some(
          (url) => new URL(url).pathname === "/api/games-db" && !new URL(url).searchParams.get("q"),
        ),
      );
      assert.deepEqual(errors, []);
      console.log({
        width,
        coldMs: cold,
        warmMs: warm,
        indexGets: indexRequests().length,
        errors: errors.length,
      });
    } catch (e) {
      console.error(
        width,
        page.url(),
        (await page.locator("body").innerText()).slice(0, 850),
        errors,
      );
      await page.screenshot({ path: "../search-failure-" + width + ".png" });
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
