import { describe, expect, it } from "vitest";
import { toPublicProduct, publicSearchFields } from "../public-product.server";
import { availableSearchOffers, findSearchOffer } from "./offers";
import { offerSearch, productSearch } from "./selection";

const account = {
  id: "mk8",
  title: "Mario Kart 8 Deluxe",
  kind: "game",
  stock: 3,
  price: 7000,
  platform: "switch1",
  types: [
    { id: "t_off", name: "حساب أوفلاين", price: 7000 },
    { id: "t_on", name: "حساب أونلاين", price: 18000, originalPrice: 21000 },
  ],
};
const online = { purchase: "online" as const };
const card = {
  id: "card",
  kind: "digital_code",
  schemaId: "gift_card",
  title: "Nintendo eShop",
  isInfiniteStock: true,
  price: 7250,
  options: [
    { id: "jp", name: "🇯🇵 Japan" },
    { id: "us", name: "USA" },
  ],
  variants: [
    { id: "y500", optionId: "jp", name: "¥500", price: 7250 },
    { id: "y5000", optionId: "jp", name: "¥5,000", price: 72500 },
    { id: "us5000", optionId: "us", name: "¥5,000", price: 68000 },
  ],
};
const yen = {
  purchase: "card" as const,
  region: "JP" as const,
  currency: "JPY" as const,
  value: 5000,
};

describe("selectable storefront offers", () => {
  it("leaves the default listing alone and prices only the matching tier", () => {
    const original = structuredClone(account);
    expect(findSearchOffer(account, {})).toBeUndefined();
    expect(findSearchOffer(account, online)).toMatchObject({
      typeId: "t_on",
      price: 18000,
      originalPrice: 21000,
    });
    expect(findSearchOffer(account, { ...online, maxPrice: 18000, exclusiveMax: true })).toBeNull();
    expect(account).toEqual(original);
  });
  it.each([
    { id: "" },
    { id: "t_off" },
    { stock: 0 },
    { available: false },
    { price: 0 },
    { active: false },
    { hidden: true },
    { optionId: "absent" },
  ])("does not inherit the headline price for a broken or unavailable tier %j", (broken) => {
    const types = [account.types[0], { ...account.types[1], ...broken }];
    expect(findSearchOffer({ ...account, types }, online)).toBeNull();
  });
  it("checks the parent of a typed price and its device, including a snake-case legacy parent", () => {
    const product = {
      ...account,
      platform: "both",
      options: [
        { id: "o", name: "Standard", platform: "switch1" },
        { id: "o2", name: "Premium", platform: "switch2" },
      ],
      types: [{ ...account.types[1], option_id: "o" }],
    };
    expect(findSearchOffer(product, { ...online, platform: "switch2" })).toBeNull();
    expect(findSearchOffer(product, { ...online, platform: "switch1" })).toMatchObject({
      price: 18000,
      optionId: "o",
      typeId: "t_on",
    });
    expect(
      findSearchOffer({ ...product, options: [{ id: "o", name: "Standard", stock: 0 }] }, online),
    ).toBeNull();
  });
  it("uses Switch 2 edition evidence and the real edition selection, not just device support", () => {
    const base = { id: "1", kind: "game", price: 7000, platform: "both", isInfiniteStock: true };
    expect(findSearchOffer(base, { platform: "switch2", edition: true })).toBeNull();
    expect(
      findSearchOffer(
        { ...base, editions: [{ id: "s2", name: "Switch 2 Edition", price: 17000 }] },
        { platform: "switch2", edition: true },
      ),
    ).toMatchObject({ editionId: "s2", price: 17000 });
  });
  it("does not treat a separate add-on or title suffix Deluxe as included extras", () => {
    expect(
      findSearchOffer(
        { ...account, dlcs: [{ id: "extra", price: 5000 }] },
        { ...online, withDlc: true },
      ),
    ).toBeNull();
    const types = [{ ...account.types[1], name: "Online + DLC" }];
    expect(findSearchOffer({ ...account, types }, { ...online, withDlc: true })).toMatchObject({
      price: 18000,
    });
    expect(
      findSearchOffer(
        { ...account, title: "Mario Kart 8 Booster Course Pass" },
        { purchase: "dlc" },
      ),
    ).toBeTruthy();
  });
  it("requires confirmed stock for account offers and ignores readOffers' automatic account fallback", () => {
    const base = { id: "game", kind: "game", price: 15000, stock: 1 };
    expect(findSearchOffer({ ...account, stock: 0 }, online)).toBeNull();
    expect(findSearchOffer({ ...base }, { purchase: "offline" })).toBeNull();
    expect(
      findSearchOffer(
        { ...base, types: [{ id: "u", name: "Unknown", price: 12000 }] },
        { purchase: "offline" },
      ),
    ).toBeNull();
    expect(
      findSearchOffer(
        { ...base, accountOnlineEnabled: true, accountOnlineStock: 1, accountOnlinePrice: 22000 },
        online,
      ),
    ).toBeNull();
    expect(
      findSearchOffer(
        { ...base, accountOnlineEnabled: true, accountOnlineStock: 1, accountOnlinePrice: 15000 },
        online,
      ),
    ).toMatchObject({ hubKind: "accountOnline", price: 15000 });
  });
  it("checks the actual lending and sale channels, including stock and condition", () => {
    const p = {
      id: "game",
      kind: "game",
      price: 15000,
      stock: 1,
      lendEnabled: true,
      lendCopies: 2,
      lendAvailableNow: true,
      lendPrice: 15000,
    };
    expect(findSearchOffer(p, { purchase: "cartridge" })).toBeNull();
    expect(findSearchOffer(p, { purchase: "rental" })).toMatchObject({ hubKind: "lend" });
    const disc = { ...p, discEnabled: true, discStock: 1, discCondition: "used", discPrice: 15000 };
    expect(findSearchOffer(disc, { purchase: "cartridge", used: true })).toMatchObject({
      hubKind: "disc",
    });
    expect(findSearchOffer({ ...disc, discStock: 0 }, { purchase: "cartridge" })).toBeNull();
  });
  it("resolves the currency and face value on one available regional selection", () => {
    expect(findSearchOffer(card, yen)).toMatchObject({
      optionId: "jp",
      typeId: "y5000",
      price: 72500,
    });
    expect(findSearchOffer(card, { ...yen, maxPrice: 70000 })).toBeNull();
    expect(findSearchOffer(card, { ...yen, currency: "USD" })).toBeNull();
    expect(findSearchOffer({ ...card, options: [card.options[1]] }, yen)).toBeNull();
  });
  it("rechecks the exact hint against current eligibility and price", () => {
    const hint = offerSearch(findSearchOffer(account, online)!);
    expect(productSearch(hint)).toEqual(hint);
    expect(productSearch({ offer: ["bad"] })).toEqual({});
    expect(productSearch({ offer: "v1.[" + "1".repeat(1200) })).toEqual({});
    for (const update of [
      { price: 16000 },
      { stock: 0 },
      { id: "replacement" },
      { name: "Offline" },
    ]) {
      const changed = { ...account, types: [account.types[0], { ...account.types[1], ...update }] };
      expect([...availableSearchOffers(changed)].map(offerSearch)).not.toContainEqual(hint);
    }
  });
  it("projects only compact safe evidence from a redacted record and preserves legacy tiers", () => {
    const raw = {
      ...card,
      mpLocalPlayers: "1-4",
      languagesText: ["Arabic"],
      provider: "secret",
      variants: card.variants.map((v) => ({
        ...v,
        cost: 1234,
        credentials: "secret",
        supplierName: "secret",
        provider: "secret",
        nested: { secret: "secret" },
        note: "secret",
      })),
    };
    const fields = publicSearchFields(toPublicProduct(raw));
    expect(JSON.stringify(fields)).not.toMatch(
      /secret|1234|cost|credentials|provider|supplier|note/,
    );
    expect(fields.searchFacts).toEqual({ singleConsole: [1, 4], arabicText: true });
    expect(
      findSearchOffer({ ...fields, id: card.id, kind: card.kind, price: card.price }, yen),
    ).toMatchObject({ typeId: "y5000", price: 72500 });
  });
  it("separates wireless, language channel, local and online counts", () => {
    const p = {
      ...account,
      languagesAudio: ["Arabic"],
      mpLocalPlayers: "1-2",
      mpOnlinePlayers: "1-12",
    };
    expect(findSearchOffer(p, { arabicText: true })).toBeNull();
    expect(findSearchOffer(p, { mode: "singleConsole", players: 4 })).toBeNull();
    expect(findSearchOffer(p, { mode: "online", players: 4 })).toBeUndefined();
    expect(
      findSearchOffer(
        { ...account, mpLocalWireless: true, numberOfPlayers: "1-4" },
        { mode: "singleConsole", players: 2 },
      ),
    ).toBeNull();
    expect(
      findSearchOffer(
        { ...account, mpLocalPlayers: true, mpOnlinePlayers: true, numberOfPlayers: "1-4" },
        { mode: "singleConsole", players: 2 },
      ),
    ).toBeNull();
  });
});
