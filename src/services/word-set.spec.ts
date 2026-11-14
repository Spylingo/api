import { HttpException } from "@nestjs/common";

import { WordSetService } from "./word-set.service";
import { wordsetIdFromSku, wordsetSku } from "./economy.rules";
import { PaymentsService } from "./payments.service";

const words = (n: number) => Array.from({ length: n }, (_, i) => ({ w: `word${i}`, t: `слово${i}` }));
const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return ((e as HttpException).getResponse() as { code: string }).code;
  }
  return "";
};

const make = (over: { plus?: boolean; entitled?: boolean; owned?: boolean; count?: number; set?: any } = {}) => {
  const sets: any = {
    find: jest.fn(async () => []),
    findOne: jest.fn(async () => over.set ?? null),
    count: jest.fn(async () => over.count ?? 0),
    create: jest.fn((x: any) => x),
    save: jest.fn(async (x: any) => ({ id: 9, ...x })),
    query: jest.fn(async () => [{ lang: "en" }, { lang: "uk" }]),
    manager: {
      transaction: jest.fn(async (fn: any) =>
        fn({ query: jest.fn(async (sql: string) => (sql.includes("language_entity") ? [{ id: 1, lang: "en" }, { id: 2, lang: "uk" }] : [{ id: 1 }])) }),
      ),
    },
  };
  const owned: any = { findOne: jest.fn(async () => (over.owned ? { id: 1 } : null)), find: jest.fn(async () => []) };
  const rights: any = { findOne: jest.fn(async () => (over.entitled ? { id: 1 } : null)) };
  const subs: any = { isPlus: jest.fn(async () => !!over.plus) };
  return { svc: new WordSetService(sets, owned, rights, subs), sets, owned, rights };
};
const input = (n = 25, over = {}) => ({ name: "Mine", language: "en", translation: "uk", words: words(n), ...over });

describe("sku helpers", () => {
  it("round-trips a word set sku", () => {
    expect(wordsetIdFromSku(wordsetSku(12))).toBe(12);
    expect(wordsetIdFromSku("wordset:x")).toBeNull();
    expect(wordsetIdFromSku("seals_500")).toBeNull();
  });
});

describe("own word sets", () => {
  it("need Agency+ or the unlock", async () => {
    expect(await code(make().svc.createCustom(1, input()))).toBe("PLUS_REQUIRED");
    expect((await make({ plus: true }).svc.createCustom(1, input())).id).toBe(9);
    expect((await make({ entitled: true }).svc.createCustom(1, input())).id).toBe(9);
  });
  it("validate size, repeats, languages and the per-player limit", async () => {
    const t = make({ plus: true });
    expect(await code(t.svc.createCustom(1, input(24)))).toBe("TOO_FEW_WORDS");
    expect(await code(t.svc.createCustom(1, input(25, { words: [...words(24), { w: "word0", t: "x" }] })))).toBe("BAD_WORDS");
    expect(await code(t.svc.createCustom(1, input(25, { name: " " })))).toBe("BAD_NAME");
    t.sets.query.mockResolvedValueOnce([{ lang: "en" }]);
    expect(await code(t.svc.createCustom(1, input()))).toBe("LANGUAGE_UNAVAILABLE");
    expect(await code(make({ plus: true, count: 20 }).svc.createCustom(1, input()))).toBe("LIMIT_REACHED");
  });
});

describe("packs", () => {
  it("need a sane price", async () => {
    const t = make();
    expect(await code(t.svc.adminCreate(input(25, { priceUsdCents: 10 })))).toBe("BAD_PRICE");
    expect((await t.svc.adminCreate(input(25, { priceUsdCents: 299 }))).id).toBe(9);
  });
  it("are sold only while active and priced", async () => {
    expect(await make().svc.productForSku("wordset:3")).toBeNull();
    const t = make({ set: { id: 3, kind: "pack", priceUsdCents: 299, name: "A1", active: true } });
    expect(await t.svc.productForSku("wordset:3")).toEqual({ sku: "wordset:3", seals: 0, usdCents: 299, title: "A1" });
  });
  it("grant is idempotent for the unlock and a pack", async () => {
    const t = make();
    const saved: any[] = [];
    const em: any = { findOne: jest.fn(async (_e: any, o: any) => saved.find((s) => s.userId === o.where.userId && (s.key === o.where.key || s.setId === o.where.setId)) ?? null), save: jest.fn(async (_e: any, x: any) => saved.push(x)) };
    await t.svc.grant(1, "custom_sets", em);
    await t.svc.grant(1, "custom_sets", em);
    await t.svc.grant(1, "wordset:4", em);
    await t.svc.grant(1, "wordset:4", em);
    expect(saved).toEqual([{ userId: 1, key: "custom_sets" }, { userId: 1, setId: 4 }]);
  });
  it("can be played only when bought; own sets only by their owner with access", async () => {
    const pack = { id: 4, kind: "pack", name: "P", language: "en", translation: "uk", words: words(25) };
    expect(await code(make({ set: pack }).svc.forRoom(1, 4))).toBe("PACK_NOT_OWNED");
    expect((await make({ set: pack, owned: true }).svc.forRoom(1, 4)).category).toBe(1);
    const mine = { id: 5, kind: "custom", ownerId: 1, name: "M", language: "en", translation: "uk", words: words(25) };
    expect(await code(make({ set: { ...mine, ownerId: 2 }, plus: true }).svc.forRoom(1, 5))).toBe("SET_NOT_FOUND");
    expect(await code(make({ set: mine }).svc.forRoom(1, 5))).toBe("PLUS_REQUIRED");
    expect((await make({ set: mine, plus: true }).svc.forRoom(1, 5)).wordLang).toBe(1);
  });
});

describe("PaymentsService word products", () => {
  const economy = { adultConfirmed: jest.fn(async () => true), createPayment: jest.fn() };
  const ws = { productForSku: jest.fn(), canCustom: jest.fn(), ownsPack: jest.fn() };
  const svc = new PaymentsService(economy as any, { isPlus: jest.fn() } as any, ws as any);
  beforeEach(() => jest.clearAllMocks());
  it("refuses what the player already has", async () => {
    ws.canCustom.mockResolvedValue(true);
    expect(await code(svc.checkout(1, "paddle", "custom_sets"))).toBe("ALREADY_OWNED");
    ws.productForSku.mockResolvedValue({ sku: "wordset:3", seals: 0, usdCents: 299 });
    ws.ownsPack.mockResolvedValue(true);
    expect(await code(svc.checkout(1, "paddle", "wordset:3"))).toBe("ALREADY_OWNED");
    expect(economy.createPayment).not.toHaveBeenCalled();
  });
  it("404s for a pack that is not for sale", async () => {
    ws.productForSku.mockResolvedValue(null);
    expect(await code(svc.checkout(1, "paddle", "wordset:99"))).toBe("PACK_NOT_FOUND");
  });
});
