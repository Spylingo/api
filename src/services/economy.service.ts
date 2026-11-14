import { HttpException, HttpStatus, Injectable, Logger, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, Repository } from "typeorm";

import { WordSetService } from "./word-set.service";

import {
  EntitlementEntity,
  EquippedSlotEntity,
  ItemEntity,
  LedgerEntity,
  PaymentEntity,
  PurchaseEntity,
  UserEntity,
  UserItemEntity,
  WalletEntity,
} from "@entities";

import {
  CRYPTO_CONFIRMATIONS,
  LedgerReason,
  packBySku,
  Product,
  PaymentProvider,
  SEAL_PACKS,
  SUPPORTER_KEY,
  SUPPORTER_PUBLIC_KEY,
  SUPPORTER_WALL_LIMIT,
  SLOTS,
  sealsToUsdCents,
  Slot,
  smallestPackFor,
} from "./economy.rules";

const fail = (status: HttpStatus, code: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ message: code, code, ...extra }, status);

export interface SettleInput {
  provider: PaymentProvider;
  externalId: string;
  /** What the provider reports now. */
  status: "pending" | "paid" | "failed";
  confirmations?: number;
}

/**
 * Seals, the shop and money in. The balance changes only through `credit()`, which writes a ledger
 * row and the cached wallet in one transaction; `refKey` is unique, so a repeated event (a webhook
 * delivered twice, a double click) never pays or charges twice.
 * Purchases are for adult accounts only (`adultConfirmedAt`); guests and Academy students have none.
 */
@Injectable()
export class EconomyService {
  private readonly logger = new Logger("EconomyService");

  constructor(
    private readonly db: DataSource,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(ItemEntity) private readonly items: Repository<ItemEntity>,
    @InjectRepository(UserItemEntity) private readonly owned: Repository<UserItemEntity>,
    @InjectRepository(EquippedSlotEntity) private readonly equipped: Repository<EquippedSlotEntity>,
    @InjectRepository(WalletEntity) private readonly wallets: Repository<WalletEntity>,
    @InjectRepository(LedgerEntity) private readonly ledger: Repository<LedgerEntity>,
    @InjectRepository(PurchaseEntity) private readonly purchases: Repository<PurchaseEntity>,
    @InjectRepository(PaymentEntity) private readonly payments: Repository<PaymentEntity>,
    @Optional() private readonly wordSets?: WordSetService,
  ) {}

  // ---- reading

  async balance(userId: number): Promise<number> {
    return (await this.wallets.findOne({ where: { userId } }))?.balance ?? 0;
  }

  async adultConfirmed(userId: number): Promise<boolean> {
    const user = await this.users.findOne({ where: { id: userId } });
    return !!user?.adultConfirmedAt && (user.type?.level ?? 0) >= 1;
  }

  private async requireAdult(userId: number) {
    if (!(await this.adultConfirmed(userId))) throw fail(HttpStatus.FORBIDDEN, "ADULT_REQUIRED");
  }

  /** The shop window: Seal packs and active items with both prices. */
  async catalog() {
    const items = await this.items.find({ where: { active: true }, order: { slot: "ASC", sort: "ASC" } });
    return {
      packs: SEAL_PACKS,
      items: items.map((i) => ({
        id: i.id,
        sku: i.sku,
        slot: i.slot,
        name: i.name,
        priceSeals: i.priceSeals,
        priceUsdCents: sealsToUsdCents(i.priceSeals),
        meta: i.meta,
      })),
    };
  }

  // ---- admin: the item catalog

  /** Every item including hidden ones, with how many accounts own it. */
  async adminItems() {
    const [items, counts] = await Promise.all([
      this.items.find({ order: { slot: "ASC", sort: "ASC", id: "ASC" } }),
      this.owned
        .createQueryBuilder("u")
        .select("u.itemId", "itemId")
        .addSelect("COUNT(*)", "n")
        .groupBy("u.itemId")
        .getRawMany<{ itemId: number; n: string }>(),
    ]);
    const owners = new Map(counts.map((c) => [Number(c.itemId), Number(c.n)]));
    return items.map((i) => ({
      id: i.id,
      sku: i.sku,
      slot: i.slot,
      name: i.name,
      priceSeals: i.priceSeals,
      active: i.active,
      sort: i.sort,
      owners: owners.get(i.id) ?? 0,
    }));
  }

  /** Creates (no `id`) or edits an item. The sku and slot of an existing item never change. */
  async adminSaveItem(
    id: number | undefined,
    input: { sku?: string; slot?: string; name: string; priceSeals: number; active: boolean; sort: number },
  ) {
    if (id) {
      const item = await this.items.findOne({ where: { id } });
      if (!item) throw fail(HttpStatus.NOT_FOUND, "ITEM_NOT_FOUND");
      await this.items.save({ ...item, name: input.name, priceSeals: input.priceSeals, active: input.active, sort: input.sort });
      return { id };
    }
    if (!input.sku || !/^[a-z0-9_]{2,60}$/.test(input.sku)) throw fail(HttpStatus.BAD_REQUEST, "BAD_SKU");
    if (!input.slot || !(SLOTS as readonly string[]).includes(input.slot)) throw fail(HttpStatus.BAD_REQUEST, "BAD_SLOT");
    if (await this.items.findOne({ where: { sku: input.sku } })) throw fail(HttpStatus.CONFLICT, "SKU_EXISTS");
    const saved = await this.items.save({
      sku: input.sku,
      slot: input.slot,
      name: input.name,
      priceSeals: input.priceSeals,
      active: input.active,
      sort: input.sort,
    });
    return { id: saved.id };
  }

  async inventory(userId: number) {
    const [mine, eq] = await Promise.all([
      this.owned.find({ where: { userId } }),
      this.equipped.find({ where: { userId } }),
    ]);
    const ids = mine.map((m) => m.itemId);
    const items = ids.length ? (await this.items.find()).filter((i) => ids.includes(i.id)) : [];
    return {
      balance: await this.balance(userId),
      adult: await this.adultConfirmed(userId),
      items: items.map((i) => ({ sku: i.sku, slot: i.slot, name: i.name, meta: i.meta })),
      equipped: Object.fromEntries(
        eq.map((e) => [e.slot, items.find((i) => i.id === e.itemId)?.sku ?? null]),
      ) as Partial<Record<Slot, string | null>>,
    };
  }

  /**
   * Agency+ "image of the month": the exclusive skin of the current UTC month (an inactive item with
   * `meta.source = "monthly"`, `meta.month = "YYYY-MM"`) goes into the inventory of a player whose subscription
   * was active this month, and stays forever. Idempotent; returns the sku when newly granted.
   */
  async grantMonthly(userId: number, now = new Date()): Promise<string | null> {
    const month = now.toISOString().slice(0, 7);
    const hidden = await this.items.find({ where: { active: false } });
    const item = hidden.find((i) => i.meta?.source === "monthly" && i.meta?.month === month);
    if (!item) return null;
    if (await this.owned.findOne({ where: { userId, itemId: item.id } })) return null;
    await this.owned.save({ userId, itemId: item.id });
    return item.sku;
  }

  // ---- the ledger

  /**
   * Adds `delta` (may be negative) to the balance. Returns `applied: false` when this `refKey`
   * was already booked: the repeat changes nothing. Throws `NOT_ENOUGH` instead of going below 0.
   */
  async credit(
    userId: number,
    delta: number,
    reason: LedgerReason,
    refKey: string,
    manager?: EntityManager,
  ): Promise<{ applied: boolean; balance: number }> {
    if (!Number.isInteger(delta) || delta === 0) throw fail(HttpStatus.BAD_REQUEST, "BAD_AMOUNT");
    const run = async (m: EntityManager) => {
      const dup = await m.findOne(LedgerEntity, { where: { refKey } });
      if (dup) return { applied: false, balance: dup.balanceAfter };
      await m.query(`INSERT INTO "wallet_entity" ("userId") VALUES ($1) ON CONFLICT DO NOTHING`, [userId]);
      const wallet = await m.findOne(WalletEntity, { where: { userId }, lock: { mode: "pessimistic_write" } });
      const next = (wallet?.balance ?? 0) + delta;
      if (next < 0) throw fail(HttpStatus.PAYMENT_REQUIRED, "NOT_ENOUGH", { balance: wallet?.balance ?? 0 });
      await m.save(LedgerEntity, { userId, delta, balanceAfter: next, reason, refKey });
      await m.save(WalletEntity, { userId, balance: next });
      return { applied: true, balance: next };
    };
    return manager ? run(manager) : this.db.transaction(run);
  }

  // ---- the shop

  /** Buys an item for Seals. When the balance is short, says how many are missing and which pack covers it. */
  async buyItem(userId: number, sku: string) {
    await this.requireAdult(userId);
    const item = await this.items.findOne({ where: { sku, active: true } });
    if (!item) throw fail(HttpStatus.NOT_FOUND, "ITEM_NOT_FOUND");
    if (await this.owned.findOne({ where: { userId, itemId: item.id } })) {
      throw fail(HttpStatus.CONFLICT, "ITEM_OWNED");
    }
    const balance = await this.balance(userId);
    if (balance < item.priceSeals) {
      const missing = item.priceSeals - balance;
      throw fail(HttpStatus.PAYMENT_REQUIRED, "NOT_ENOUGH", { balance, missing, pack: smallestPackFor(missing) });
    }
    return this.db.transaction(async (m) => {
      const res = await this.credit(userId, -item.priceSeals, "item", `item:${userId}:${item.id}`, m);
      if (!res.applied) throw fail(HttpStatus.CONFLICT, "ITEM_OWNED");
      await m.save(UserItemEntity, { userId, itemId: item.id });
      await m.save(PurchaseEntity, { userId, itemId: item.id, price: item.priceSeals });
      return { balance: res.balance, sku: item.sku };
    });
  }

  /** Puts an owned item into its slot (or empties the slot with `sku = null`). */
  async equip(userId: number, slot: string, sku: string | null) {
    if (!(SLOTS as readonly string[]).includes(slot)) throw fail(HttpStatus.BAD_REQUEST, "BAD_SLOT");
    const current = await this.equipped.findOne({ where: { userId, slot } });
    if (sku === null) {
      if (current) await this.equipped.delete({ id: current.id });
      return { slot, sku: null };
    }
    const item = await this.items.findOne({ where: { sku } });
    if (!item || item.slot !== slot) throw fail(HttpStatus.NOT_FOUND, "ITEM_NOT_FOUND");
    if (!(await this.owned.findOne({ where: { userId, itemId: item.id } }))) {
      throw fail(HttpStatus.FORBIDDEN, "ITEM_NOT_OWNED");
    }
    await this.equipped.save({ ...(current ?? {}), userId, slot, itemId: item.id });
    return { slot, sku };
  }

  // ---- money in

  async isSupporter(userId: number): Promise<boolean> {
    return !!(await this.db.getRepository(EntitlementEntity).findOne({ where: { userId, key: SUPPORTER_KEY } }));
  }

  async isSupporterPublic(userId: number): Promise<boolean> {
    return !!(await this.db.getRepository(EntitlementEntity).findOne({ where: { userId, key: SUPPORTER_PUBLIC_KEY } }));
  }

  /** Opt in or out of the thank-you wall; only a supporter can opt in. Returns the new state. */
  async setSupporterPublic(userId: number, on: boolean): Promise<boolean> {
    const repo = this.db.getRepository(EntitlementEntity);
    if (!on) {
      await repo.delete({ userId, key: SUPPORTER_PUBLIC_KEY });
      return false;
    }
    if (!(await this.isSupporter(userId))) throw fail(HttpStatus.FORBIDDEN, "NOT_SUPPORTER");
    if (!(await this.isSupporterPublic(userId))) await repo.save({ userId, key: SUPPORTER_PUBLIC_KEY });
    return true;
  }

  /** Public thank-you wall: only supporters who opted in, newest first. Names only, no amounts. */
  async supporterWall(): Promise<{ username: string; color: string }[]> {
    const rows: { username: string; color: string }[] = await this.users.query(
      `SELECT u."username", u."color"
         FROM entitlement_entity p
         JOIN entitlement_entity s ON s."userId" = p."userId" AND s."key" = $1
         JOIN user_entity u ON u."id" = p."userId"
        WHERE p."key" = $2
        ORDER BY p."createdAt" DESC
        LIMIT $3`,
      [SUPPORTER_KEY, SUPPORTER_PUBLIC_KEY, SUPPORTER_WALL_LIMIT],
    );
    return rows.map((r) => ({ username: r.username, color: r.color }));
  }

  /** Which of the given users are supporters (one query, for lists). */
  async supportersAmong(userIds: number[]): Promise<Set<number>> {
    if (userIds.length === 0) return new Set();
    const rows = await this.db
      .getRepository(EntitlementEntity)
      .find({ where: { userId: In(userIds), key: SUPPORTER_KEY } });
    return new Set(rows.map((row) => row.userId));
  }

  /** A pack payment was started at a provider: remember it as pending. */
  async createPayment(userId: number, provider: PaymentProvider, externalId: string, what: string | Product) {
    await this.requireAdult(userId);
    // a Seal pack by sku, or an already resolved product (word set, unlock) with `seals: 0`
    const pack = typeof what === "string" ? packBySku(what) : what;
    if (!pack) throw fail(HttpStatus.NOT_FOUND, "PACK_NOT_FOUND");
    return this.payments.save({
      userId,
      provider,
      externalId,
      sku: pack.sku,
      seals: pack.seals,
      amountCents: pack.usdCents,
      currency: "USD",
      status: "pending",
      confirmations: 0,
    });
  }

  /**
   * A provider reported the state of a payment (webhook). Idempotent: the Seals are booked once, under
   * `payment:<id>`, however many times this is called. Crypto needs `CRYPTO_CONFIRMATIONS` confirmations.
   */
  async settlePayment(input: SettleInput) {
    const { provider, externalId } = input;
    return this.db.transaction(async (m) => {
      const pay = await m.findOne(PaymentEntity, {
        where: { provider, externalId },
        lock: { mode: "pessimistic_write" },
      });
      if (!pay) throw fail(HttpStatus.NOT_FOUND, "PAYMENT_NOT_FOUND");
      if (pay.status === "paid" || pay.status === "refunded") return { status: pay.status, credited: false };

      pay.confirmations = Math.max(pay.confirmations, input.confirmations ?? 0);
      let status = input.status;
      if (status === "paid" && provider === "nowpayments" && pay.confirmations < CRYPTO_CONFIRMATIONS) {
        status = "pending";
      }
      pay.status = status;
      if (status === "paid") pay.paidAt = new Date();
      await m.save(PaymentEntity, pay);

      if (status !== "paid") return { status, credited: false };
      if (pay.seals === 0) {
        // not a Seal pack: a donation, a word pack or the custom-sets unlock
        if (pay.sku.startsWith("donate:")) {
          if (!(await m.findOne(EntitlementEntity, { where: { userId: pay.userId, key: SUPPORTER_KEY } }))) {
            await m.save(EntitlementEntity, { userId: pay.userId, key: SUPPORTER_KEY });
          }
          return { status, credited: false };
        }
        await this.wordSets?.grant(pay.userId, pay.sku, m);
        return { status, credited: false };
      }
      const res = await this.credit(pay.userId, pay.seals, "pack", `payment:${pay.id}`, m);
      return { status, credited: res.applied };
    });
  }

  /** Purchase history of a player: Seal packs paid and items bought. */
  async history(userId: number) {
    const [payments, purchases] = await Promise.all([
      this.payments.find({ where: { userId }, order: { createdAt: "DESC" } }),
      this.purchases.find({ where: { userId }, order: { createdAt: "DESC" } }),
    ]);
    return {
      payments: payments.map((p) => ({
        id: p.id,
        provider: p.provider,
        sku: p.sku,
        seals: p.seals,
        amountCents: p.amountCents,
        status: p.status,
        at: p.createdAt,
      })),
      purchases: purchases.map((p) => ({ itemId: p.itemId, price: p.price, at: p.createdAt })),
    };
  }
}
