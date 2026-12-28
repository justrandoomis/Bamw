import sharp from "sharp";
import { fixtures, picture } from "./search-cover-fixtures.mjs";
import { application, buildCovers } from "./search-cover-build.mjs";

const app = await application();
const { products, images } = await fixtures();
const { index, stats } = await buildCovers(
  app,
  { products, revision: "bench" },
  { image: (url) => images.get(url.slice(8)) },
);
console.log(JSON.stringify({ corpus: "synthetic", ...stats }));

async function benchmark(name, seeds, firstNegative) {
  let first = 0,
    top3 = 0,
    positive = 0,
    negative = 0,
    falseMatches = 0,
    nearestNegative = 1,
    worstPositive = 0;
  let smallestGap = 1,
    shared = 0,
    together = 0,
    similar = 0,
    similarFirst = 0,
    similarGrouped = 0,
    largestSiblingGap = 0;
  const timings = [];
  const failures = [];
  async function check(image, id, variant) {
    const { data, info } = await sharp(image)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const start = performance.now();
    const accepted = app.matchCovers(index, data, info.width, info.height);
    timings.push(performance.now() - start);
    const all = app.scoreCovers(index, data, info.width, info.height);
    if (id == null) {
      negative++;
      if (accepted.length) falseMatches++;
      if (all.length) nearestNegative = Math.min(nearestNegative, all[0].score);
      return;
    }
    positive++;
    const valid = ["cover-" + id];
    if (id === 0) {
      valid.push("cover-twin");
      shared++;
      if (valid.every((id) => accepted.includes(id))) together++;
    }
    const expected = (id) => valid.includes(id);
    if (expected(accepted[0])) first++;
    else failures.push({ id, variant, best: all[0] });
    if (accepted.slice(0, 3).some(expected)) top3++;
    const target = all.find((x) => expected(x.id))?.score ?? 1;
    const wrong = all.find((x) => !expected(x.id))?.score ?? 1;
    smallestGap = Math.min(smallestGap, wrong - target);
    worstPositive = Math.max(worstPositive, target);
  }

  for (const i of seeds) {
    const src = images.get(i + ".png");
    const screenshot = await sharp({
      create: { width: 640, height: 620, channels: 3, background: "#1c2038" },
    })
      .composite([
        { input: src, left: 52, top: 84 },
        { input: images.get(((i + 1) % 24) + ".png"), left: 398, top: 84 },
      ])
      .png()
      .toBuffer();
    await check(src, i, "original");
    await check(await sharp(src).resize(90).png().toBuffer(), i, "thumbnail");
    await check(await sharp(src).jpeg({ quality: 24 }).toBuffer(), i, "jpeg");
    await check(await sharp(src).modulate({ brightness: 0.68 }).png().toBuffer(), i, "dim");
    await check(
      await sharp(src)
        .extend({ top: 24, bottom: 24, left: 16, right: 16, background: "white" })
        .png()
        .toBuffer(),
      i,
      "border",
    );
    await check(await sharp(src).rotate(3, { background: "#202242" }).png().toBuffer(), i, "turn");
    await check(
      await sharp(screenshot)
        .extract({ left: 54, top: 87, width: 315, height: 474 })
        .png()
        .toBuffer(),
      i,
      "screenshot",
    );
    await check(images.get("square-" + i + ".png"), i, "square");
    // Add an edition badge, keeping the rest of the illustration identical.
    const badge = await sharp({
      create: { width: 54, height: 32, channels: 3, background: "#f6f4cf" },
    })
      .png()
      .toBuffer();
    const sibling = await sharp(src)
      .composite([{ input: badge, top: 40, left: 250 }])
      .ensureAlpha()
      .raw()
      .toBuffer();
    const other = "edition-" + i;
    const extra = await buildCovers(
      app,
      {
        products: [{ id: other, kind: "game", price: 1, cartridgeImage: "/covers/sibling.png" }],
        revision: "badge",
      },
      {
        image: () =>
          sharp(sibling, { raw: { width: 320, height: 480, channels: 4 } })
            .png()
            .toBuffer(),
      },
    );
    const pair = { ...index, entries: [...index.entries, ...extra.index.entries] };
    const data = await sharp(src).ensureAlpha().raw().toBuffer();
    const accepted = app.matchCovers(pair, data, 320, 480);
    const distance = app.scoreCovers(pair, data, 320, 480).find((x) => x.id === other).score;
    largestSiblingGap = Math.max(largestSiblingGap, distance);
    similar++;
    if (accepted[0] === "cover-" + i) similarFirst++;
    if (accepted.includes(other)) similarGrouped++;
  }
  for (let i = firstNegative; i < firstNegative + seeds.length * 3; i++) {
    await check(await picture(i, i % 2 === 0), null, "unrelated");
  }
  for (const background of name === "calibration"
    ? ["#fdfdfd", "#0028db", "#0e0e0e", "#8a40f1"]
    : ["black", "#0088FF", "#ececec", "#FF0088"]) {
    await check(
      await sharp({ create: { width: 150, height: 160, channels: 3, background } })
        .png()
        .toBuffer(),
      null,
      "uniform",
    );
  }
  const round = (n) => Number(n.toFixed(4));
  console.log(
    JSON.stringify({
      name,
      positive,
      first,
      top3,
      shared,
      together,
      similar,
      similarFirst,
      similarGrouped,
      largestSiblingGap: round(largestSiblingGap),
      negative,
      falseMatches,
      worstPositive: round(worstPositive),
      nearestNegative: round(nearestNegative),
      smallestGap: round(smallestGap),
      msFirst: round(timings[0]),
      msMedian: round(timings.sort((a, b) => a - b)[Math.floor(timings.length / 2)]),
      failures,
    }),
  );
}
await benchmark("calibration", [1, 2, 3, 4, 5, 6, 7, 8], 200);
if (!process.argv.includes("--calibrate-only"))
  await benchmark("acceptance", [0, ...Array.from({ length: 15 }, (_, i) => 9 + i)], 300);
