import { HttpException } from "@nestjs/common";

import {
  EntitlementEntity,
  EquippedSlotEntity,
  ItemEntity,
  LedgerEntity,
  PaymentEntity,
  PurchaseEntity,
  UserItemEntity,
  WalletEntity,
} from "@entities";
import { EconomyService } from "./economy.service";
import { CRYPTO_CONFIRMATIONS, donationProduct, sealsToUsdCents, smallestPackFor } from "./economy.rules";

/** In-memory tables behind the same calls the service makes on repositories and on a transaction manager. */
class Store {
  tables = new Map<unknown, Record<string, any>[]>();
  seq = 0;
  rows = (t: unknown) => this.tables.get(t) ?? (this.tables.set(t, []), this.tables.get(t)!);
  match = (r: Record<string, any>, where: Record<string, any> = {}) =>
    Object.entries(where).every(([k, v]) => r[k] === v);
  findOne = async (t: unknown, o: any = {}) => this.rows(t).find((r) => this.match(r, o.where)) ?? null;
  find = async (t: unknown, o: any = {}) => this.rows(t).filter((r) => this.match(r, o.where));
  save = async (t: unknown, row: Record<string, any>) => {
    const unique = t === LedgerEntity ? "refKey" : null;
    if (unique && this.rows(t).some((r) => r[unique] === row[unique])) throw Object.assign(new Error("dup"), { code: "23505" });
    const key = t === WalletEntity ? "userId" : "id";
    const existing = row[key] !== undefined ? this.rows(t).find((r) => r[key] === row[key]) : undefined;
    if (existing) return Object.assign(existing, row);
    const created = { ...row, ...(key === "id" ? { id: ++this.seq } : {}), createdAt: new Date() };
    this.rows(t).push(created);
    return created;
  };
  query = async (_sql: string, [userId]: number[]) => {
    if (!this.rows(WalletEntity).some((w) => w.userId === userId)) this.rows(WalletEntity).push({ userId, balance: 0 });
  };
  delete = async (t: unknown, where: any) => {
    this.tables.set(t, this.rows(t).filter((r) => !this.match(r, where)));
  };
}

const repo = (s: Store, t: unknown) => ({
  findOne: (o: any) => s.findOne(t, o),
  find: (o: any) => s.find(t, o),
  save: (row: any) => s.save(t, row),
  delete: (w: any) => s.delete(t, w),
});

const setup = () => {
  const s = new Store();
  const db = { transaction: async (fn: (m: Store) => unknown) => fn(s), getRepository: (t: unknown) => repo(s, t) };
  s.rows(ItemEntity).push(
    { id: 1, sku: "skin_ninja", slot: "skin", name: "Ninja", priceSeals: 1800, active: true, sort: 1, meta: {} },
    { id: 2, sku: "back_night", slot: "back", name: "Night", priceSeals: 450, active: true, sort: 1, meta: {} },
  );
  const adult = { id: 7, adultConfirmedAt: new Date(), type: { level: 1 } };
  const minor = { id: 8, adultConfirmedAt: null, type: { level: 1 } };
  const guest = { id: 9, adultConfirmedAt: new Date(), type: { level: 0 } };
  const users = { findOne: async ({ where }: any) => [adult, minor, guest].find((u) => u.id === where.id) ?? null };
  const svc = new EconomyService(
    db as any,
    users as any,
    repo(s, ItemEntity) as any,
    repo(s, UserItemEntity) as any,
    repo(s, EquippedSlotEntity) as any,
    repo(s, WalletEntity) as any,
    repo(s, LedgerEntity) as any,
    repo(s, PurchaseEntity) as any,
    repo(s, PaymentEntity) as any,
  );
  return { s, svc };
};

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return ((e as HttpException).getResponse() as { code: string }).code;
  }
  return "no error";
};

describe("economy rules", () => {
  it("shows the smallest pack that covers the missing Seals", () => {
    expect(smallestPackFor(100).seals).toBe(500);
    expect(smallestPackFor(501).seals).toBe(1300);
    expect(smallestPackFor(2800).seals).toBe(2800);
    expect(smallestPackFor(99999).seals).toBe(6000);
  });
  it("converts Seals to dollars at the 2 800 = $9.99 rate", () => {
    expect(sealsToUsdCents(2800)).toBe(999);
    expect(sealsToUsdCents(1600)).toBe(571);
  });
});

describe("EconomyService", () => {
  it("books a credit once per refKey", async () => {
    const { svc } = setup();
    expect(await svc.credit(7, 500, "mission", "mission:1")).toEqual({ applied: true, balance: 500 });
    expect(await svc.credit(7, 500, "mission", "mission:1")).toEqual({ applied: false, balance: 500 });
    expect(await svc.balance(7)).toBe(500);
  });

  it("never lets the balance go below zero", async () => {
    const { svc } = setup();
    await svc.credit(7, 100, "admin", "a:1");
    expect(await code(svc.credit(7, -101, "item", "i:1"))).toBe("NOT_ENOUGH");
    expect(await svc.balance(7)).toBe(100);
  });

  it("a paid donation gives the supporter badge once and no Seals", async () => {
    const { svc, s } = setup();
    const product = donationProduct("donate:5")!;
    expect(donationProduct("donate:7")).toBeNull();
    await svc.createPayment(7, "paddle", "txn_d", product);
    const pay = () => svc.settlePayment({ provider: "paddle", externalId: "txn_d", status: "paid" });
    expect(await pay()).toEqual({ status: "paid", credited: false });
    expect(await pay()).toEqual({ status: "paid", credited: false });
    expect(s.rows(EntitlementEntity).map((r) => [r.userId, r.key])).toEqual([[7, "supporter"]]);
    expect(await svc.balance(7)).toBe(0);
  });

  it("only a supporter can opt in to the thank-you wall, and can opt out again", async () => {
    const { svc, s } = setup();
    expect(await code(svc.setSupporterPublic(7, true))).toBe("NOT_SUPPORTER");
    s.rows(EntitlementEntity).push({ id: 99, userId: 7, key: "supporter" });
    expect(await svc.setSupporterPublic(7, true)).toBe(true);
    expect(await svc.setSupporterPublic(7, true)).toBe(true);
    expect(s.rows(EntitlementEntity).filter((r) => r.key === "supporter_public")).toHaveLength(1);
    expect(await svc.isSupporterPublic(7)).toBe(true);
    expect(await svc.setSupporterPublic(7, false)).toBe(false);
    expect(await svc.isSupporterPublic(7)).toBe(false);
    expect(await svc.isSupporter(7)).toBe(true);
  });

  it("credits a card payment once even if the webhook arrives twice", async () => {
    const { svc, s } = setup();
    await svc.createPayment(7, "paddle", "txn_1", "seals_1300");
    expect(await svc.settlePayment({ provider: "paddle", externalId: "txn_1", status: "paid" })).toEqual({
      status: "paid",
      credited: true,
    });
    expect(await svc.settlePayment({ provider: "paddle", externalId: "txn_1", status: "paid" })).toEqual({
      status: "paid",
      credited: false,
    });
    expect(await svc.balance(7)).toBe(1300);
    expect(s.rows(LedgerEntity)).toHaveLength(1);
  });

  it("credits crypto only after 3 confirmations", async () => {
    const { svc } = setup();
    await svc.createPayment(7, "nowpayments", "np_1", "seals_500");
    const at = (n: number) => svc.settlePayment({ provider: "nowpayments", externalId: "np_1", status: "paid", confirmations: n });
    expect((await at(1)).status).toBe("pending");
    expect(await svc.balance(7)).toBe(0);
    expect((await at(CRYPTO_CONFIRMATIONS)).credited).toBe(true);
    expect(await svc.balance(7)).toBe(500);
  });

  it("does not credit a failed payment and rejects an unknown one", async () => {
    const { svc } = setup();
    await svc.createPayment(7, "paddle", "txn_2", "seals_500");
    expect((await svc.settlePayment({ provider: "paddle", externalId: "txn_2", status: "failed" })).credited).toBe(false);
    expect(await svc.balance(7)).toBe(0);
    expect(await code(svc.settlePayment({ provider: "paddle", externalId: "nope", status: "paid" }))).toBe("PAYMENT_NOT_FOUND");
  });

  it("refuses purchases to minors, guests and unknown packs", async () => {
    const { svc } = setup();
    expect(await code(svc.createPayment(8, "paddle", "x", "seals_500"))).toBe("ADULT_REQUIRED");
    expect(await code(svc.createPayment(9, "paddle", "x", "seals_500"))).toBe("ADULT_REQUIRED");
    expect(await code(svc.buyItem(8, "back_night"))).toBe("ADULT_REQUIRED");
    expect(await code(svc.createPayment(7, "paddle", "x", "seals_1"))).toBe("PACK_NOT_FOUND");
  });

  it("buys an item once and says what is missing when the balance is short", async () => {
    const { svc } = setup();
    await svc.credit(7, 1000, "admin", "a:1");
    const short = await svc.buyItem(7, "skin_ninja").catch((e: HttpException) => e.getResponse() as any);
    expect(short).toMatchObject({ code: "NOT_ENOUGH", missing: 800, pack: { seals: 1300 } });
    expect(await svc.buyItem(7, "back_night")).toEqual({ balance: 550, sku: "back_night" });
    expect(await code(svc.buyItem(7, "back_night"))).toBe("ITEM_OWNED");
    expect(await svc.balance(7)).toBe(550);
  });

  it("equips only owned items into their own slot", async () => {
    const { svc } = setup();
    await svc.credit(7, 1000, "admin", "a:1");
    expect(await code(svc.equip(7, "back", "back_night"))).toBe("ITEM_NOT_OWNED");
    await svc.buyItem(7, "back_night");
    expect(await code(svc.equip(7, "stamp", "back_night"))).toBe("ITEM_NOT_FOUND");
    await svc.equip(7, "back", "back_night");
    expect((await svc.inventory(7)).equipped).toEqual({ back: "back_night" });
    await svc.equip(7, "back", null);
    expect((await svc.inventory(7)).equipped).toEqual({});
  });
  it("admin: creates an item, edits price and visibility, keeps sku and slot, rejects bad input", async () => {
    const { s, svc } = setup();
    s.seq = 100; // the seeded items already use ids 1 and 2
    const { id } = await svc.adminSaveItem(undefined, { sku: "back_red", slot: "back", name: "Red", priceSeals: 300, active: true, sort: 2 });
    expect(s.rows(ItemEntity).find((i) => i.id === id)).toMatchObject({ sku: "back_red", slot: "back", priceSeals: 300 });
    await svc.adminSaveItem(id, { sku: "hacked", slot: "skin", name: "Red 2", priceSeals: 350, active: false, sort: 3 });
    expect(s.rows(ItemEntity).find((i) => i.id === id)).toMatchObject({ sku: "back_red", slot: "back", name: "Red 2", priceSeals: 350, active: false });
    expect(await code(svc.adminSaveItem(undefined, { sku: "back_red", slot: "back", name: "x", priceSeals: 1, active: true, sort: 0 }))).toBe("SKU_EXISTS");
    expect(await code(svc.adminSaveItem(undefined, { sku: "Bad Sku", slot: "back", name: "x", priceSeals: 1, active: true, sort: 0 }))).toBe("BAD_SKU");
    expect(await code(svc.adminSaveItem(undefined, { sku: "ok_sku", slot: "hat", name: "x", priceSeals: 1, active: true, sort: 0 }))).toBe("BAD_SLOT");
    expect(await code(svc.adminSaveItem(999, { name: "x", priceSeals: 1, active: true, sort: 0 }))).toBe("ITEM_NOT_FOUND");
  });
});

describe("grantMonthly", () => {
  it("gives this month's hidden skin once and nothing for other months", async () => {
    const { svc, s } = setup() as any;
    s.rows(ItemEntity).push({ id: 50, sku: "skin_m202611", slot: "skin", name: "UA", priceSeals: 0, active: false, sort: 1, meta: { source: "monthly", month: "2026-11" } });
    expect(await svc.grantMonthly(7, new Date("2026-11-15T10:00:00Z"))).toBe("skin_m202611");
    expect(await svc.grantMonthly(7, new Date("2026-11-20T10:00:00Z"))).toBeNull();
    expect(await svc.grantMonthly(8, new Date("2026-12-01T00:00:00Z"))).toBeNull();
    expect(s.rows(UserItemEntity).filter((r: any) => r.itemId === 50)).toHaveLength(1);
  });
});
