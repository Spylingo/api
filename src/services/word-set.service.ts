import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { EntitlementEntity, UserWordPackEntity, WordSetEntity } from "@entities";

import { MAX_LIST_WORDS, MIN_LIST_WORDS, WordRow, wordListIssues } from "./academy.rules";
import {
  CUSTOM_SETS_KEY,
  CUSTOM_SETS_USD_CENTS,
  MAX_CUSTOM_SETS,
  Product,
  wordsetIdFromSku,
  wordsetSku,
} from "./economy.rules";
import { SubscriptionService } from "./subscription.service";
import { materializeCategory } from "./word-category";

const fail = (status: HttpStatus, code: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ message: code, code, ...extra }, status);

export interface SetInput {
  name: string;
  level?: string | null;
  language: string;
  translation: string;
  words: WordRow[];
  /** packs only */
  priceUsdCents?: number | null;
  active?: boolean;
  academyFree?: boolean;
}

const summary = (s: WordSetEntity) => ({
  id: s.id,
  name: s.name,
  level: s.level,
  language: s.language,
  translation: s.translation,
  count: s.words.length,
});

/**
 * Word sets: your own (Agency+ or the one-time unlock) and ready packs sold for money.
 * Either kind is turned into a hidden category when a room is made from it.
 */
@Injectable()
export class WordSetService {
  constructor(
    @InjectRepository(WordSetEntity) private readonly sets: Repository<WordSetEntity>,
    @InjectRepository(UserWordPackEntity) private readonly owned: Repository<UserWordPackEntity>,
    @InjectRepository(EntitlementEntity) private readonly rights: Repository<EntitlementEntity>,
    private readonly subscriptions: SubscriptionService,
  ) {}

  /** May the player make and use their own sets: Agency+ or the one-time unlock. */
  async canCustom(userId: number): Promise<boolean> {
    if (await this.subscriptions.isPlus(userId)) return true;
    return !!(await this.rights.findOne({ where: { userId, key: CUSTOM_SETS_KEY } }));
  }

  private async clean(input: SetInput, kind: "custom" | "pack") {
    const name = String(input.name ?? "").trim();
    if (!name || name.length > 80) throw fail(HttpStatus.BAD_REQUEST, "BAD_NAME");
    const words = (input.words ?? []).map((r) => ({
      w: String(r.w ?? "").trim(),
      t: String(r.t ?? "").trim(),
      ...(r.topic?.trim() ? { topic: r.topic.trim() } : {}),
    }));
    if (words.length < MIN_LIST_WORDS) throw fail(HttpStatus.UNPROCESSABLE_ENTITY, "TOO_FEW_WORDS", { min: MIN_LIST_WORDS });
    if (words.length > MAX_LIST_WORDS) throw fail(HttpStatus.UNPROCESSABLE_ENTITY, "TOO_MANY_WORDS", { max: MAX_LIST_WORDS });
    const issues = wordListIssues(words);
    if (issues.length) throw fail(HttpStatus.UNPROCESSABLE_ENTITY, "BAD_WORDS", { issues: issues.slice(0, 50) });
    const rows: { lang: string }[] = await this.sets.query(`SELECT lang FROM language_entity WHERE lang = ANY($1)`, [
      [input.language, input.translation],
    ]);
    const known = new Set(rows.map((r) => r.lang));
    if (!known.has(input.language) || !known.has(input.translation)) throw fail(HttpStatus.UNPROCESSABLE_ENTITY, "LANGUAGE_UNAVAILABLE");
    if (kind === "pack" && !(Number.isInteger(input.priceUsdCents) && input.priceUsdCents! >= 50 && input.priceUsdCents! <= 100000)) {
      throw fail(HttpStatus.BAD_REQUEST, "BAD_PRICE");
    }
    return {
      name,
      level: input.level?.trim().slice(0, 4) || null,
      language: input.language,
      translation: input.translation,
      words,
    };
  }

  // ---- the player's own sets -------------------------------------------------------------------

  /** Own sets, bought packs, and whether making sets is open; with the price of the one-time unlock. */
  async mine(userId: number) {
    const [custom, packIds, can] = await Promise.all([
      this.sets.find({ where: { kind: "custom", ownerId: userId }, order: { id: "DESC" } }),
      this.owned.find({ where: { userId } }),
      this.canCustom(userId),
    ]);
    const packs = packIds.length ? await this.sets.findByIds(packIds.map((p) => p.setId)) : [];
    return {
      canCustom: can,
      unlockUsdCents: CUSTOM_SETS_USD_CENTS,
      max: MAX_CUSTOM_SETS,
      custom: custom.map(summary),
      packs: packs.map(summary),
    };
  }

  /** One own set with its words, for the editor. */
  async getCustom(userId: number, id: number) {
    const s = await this.sets.findOne({ where: { id, kind: "custom", ownerId: userId } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    return { ...summary(s), words: s.words };
  }

  async createCustom(userId: number, input: SetInput) {
    if (!(await this.canCustom(userId))) throw fail(HttpStatus.FORBIDDEN, "PLUS_REQUIRED");
    if ((await this.sets.count({ where: { kind: "custom", ownerId: userId } })) >= MAX_CUSTOM_SETS) {
      throw fail(HttpStatus.CONFLICT, "LIMIT_REACHED", { max: MAX_CUSTOM_SETS });
    }
    const c = await this.clean(input, "custom");
    const s = await this.sets.save(this.sets.create({ ...c, kind: "custom", ownerId: userId, priceUsdCents: null, active: true }));
    return { id: s.id };
  }

  async updateCustom(userId: number, id: number, input: SetInput) {
    if (!(await this.canCustom(userId))) throw fail(HttpStatus.FORBIDDEN, "PLUS_REQUIRED");
    const s = await this.sets.findOne({ where: { id, kind: "custom", ownerId: userId } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    Object.assign(s, await this.clean(input, "custom"));
    await this.sets.save(s);
    return { id };
  }

  async removeCustom(userId: number, id: number) {
    const s = await this.sets.findOne({ where: { id, kind: "custom", ownerId: userId } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    await this.sets.manager.transaction(async (m) => {
      await m.query(`DELETE FROM category_word_entity WHERE "wordSetId" = $1`, [id]);
      await m.query(`DELETE FROM words_entity WHERE identifier LIKE $1`, [`ws:${id}:%`]);
      await m.delete(WordSetEntity, id);
    });
    return { ok: true };
  }

  // ---- the shop: ready packs ----------------------------------------------------------------------

  /** Packs for sale with the "owned" mark, plus the one-time unlock. */
  async catalog(userId: number) {
    const [packs, mine] = await Promise.all([
      this.sets.find({ where: { kind: "pack", active: true }, order: { id: "ASC" } }),
      this.owned.find({ where: { userId } }),
    ]);
    const have = new Set(mine.map((p) => p.setId));
    return {
      unlockUsdCents: CUSTOM_SETS_USD_CENTS,
      canCustom: await this.canCustom(userId),
      packs: packs.map((p) => ({ ...summary(p), sku: wordsetSku(p.id), priceUsdCents: p.priceUsdCents, owned: have.has(p.id) })),
    };
  }

  /** The product behind a `wordset:<id>` sku, or `null` when it is not for sale. */
  async productForSku(sku: string): Promise<Product | null> {
    const id = wordsetIdFromSku(sku);
    if (!id) return null;
    const s = await this.sets.findOne({ where: { id, kind: "pack", active: true } });
    if (!s || !s.priceUsdCents) return null;
    return { sku, seals: 0, usdCents: s.priceUsdCents, title: s.name };
  }

  async ownsPack(userId: number, setId: number): Promise<boolean> {
    return !!(await this.owned.findOne({ where: { userId, setId } }));
  }

  /** A paid word product reaches the player. Idempotent (unique rows). `m` is the settlement transaction. */
  async grant(userId: number, sku: string, m?: EntityManager): Promise<void> {
    const em = m ?? this.sets.manager;
    if (sku === CUSTOM_SETS_KEY) {
      if (!(await em.findOne(EntitlementEntity, { where: { userId, key: CUSTOM_SETS_KEY } }))) {
        await em.save(EntitlementEntity, { userId, key: CUSTOM_SETS_KEY });
      }
      return;
    }
    const setId = wordsetIdFromSku(sku);
    if (setId && !(await em.findOne(UserWordPackEntity, { where: { userId, setId } }))) {
      await em.save(UserWordPackEntity, { userId, setId });
    }
  }

  // ---- rooms --------------------------------------------------------------------------------------

  /** Checks that the player may play this set and builds its hidden category. */
  async forRoom(userId: number, setId: number) {
    const s = await this.sets.findOne({ where: { id: setId } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    if (s.kind === "custom") {
      if (s.ownerId !== userId) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
      if (!(await this.canCustom(userId))) throw fail(HttpStatus.FORBIDDEN, "PLUS_REQUIRED");
    } else if (!(await this.ownsPack(userId, setId))) {
      throw fail(HttpStatus.FORBIDDEN, "PACK_NOT_OWNED");
    }
    return this.sets.manager.transaction((m) =>
      materializeCategory(m, {
        column: "wordSetId",
        id: s.id,
        prefix: `ws:${s.id}:`,
        name: s.name,
        language: s.language,
        translation: s.translation,
        words: s.words,
      }),
    );
  }

  // ---- admin: packs ---------------------------------------------------------------------------------

  async adminList() {
    const rows = await this.sets.find({ where: { kind: "pack" }, order: { id: "DESC" } });
    const counts: { setId: number; n: string }[] = await this.sets.query(`SELECT "setId", COUNT(*) n FROM user_word_pack_entity GROUP BY "setId"`);
    const sold = new Map(counts.map((c) => [c.setId, Number(c.n)]));
    return rows.map((s) => ({ ...summary(s), priceUsdCents: s.priceUsdCents, active: s.active, academyFree: s.academyFree, sold: sold.get(s.id) ?? 0 }));
  }

  async adminGet(id: number) {
    const s = await this.sets.findOne({ where: { id, kind: "pack" } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    return { ...summary(s), words: s.words, priceUsdCents: s.priceUsdCents, active: s.active, academyFree: s.academyFree };
  }

  async adminCreate(input: SetInput) {
    const c = await this.clean(input, "pack");
    const s = await this.sets.save(
      this.sets.create({ ...c, kind: "pack", ownerId: null, priceUsdCents: input.priceUsdCents ?? null, active: input.active ?? true, academyFree: input.academyFree ?? false }),
    );
    return { id: s.id };
  }

  async adminUpdate(id: number, input: SetInput) {
    const s = await this.sets.findOne({ where: { id, kind: "pack" } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    Object.assign(s, await this.clean(input, "pack"), { priceUsdCents: input.priceUsdCents, active: input.active ?? s.active, academyFree: input.academyFree ?? s.academyFree });
    await this.sets.save(s);
    return { id };
  }

  /** A pack somebody bought is only hidden from the shop (it stays playable); an unsold one is deleted. */
  async adminRemove(id: number) {
    const s = await this.sets.findOne({ where: { id, kind: "pack" } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    if (await this.owned.count({ where: { setId: id } })) {
      s.active = false;
      await this.sets.save(s);
      return { hidden: true };
    }
    await this.sets.delete(id);
    return { deleted: true };
  }
}
