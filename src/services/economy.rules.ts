/** Seals (the in-game currency) and the shop: pure rules and price configuration (stage C3). */

export const SLOTS = ["back", "stamp", "skin", "emotes", "field"] as const;
export type Slot = (typeof SLOTS)[number];

export interface SealPack {
  sku: string;
  seals: number;
  /** price in US cents */
  usdCents: number;
}

/** Seal packs (defaults from Plan8). Prices live here, not in the screens. */
export const SEAL_PACKS: SealPack[] = [
  { sku: "seals_500", seals: 500, usdCents: 199 },
  { sku: "seals_1300", seals: 1300, usdCents: 499 },
  { sku: "seals_2800", seals: 2800, usdCents: 999 },
  { sku: "seals_6000", seals: 6000, usdCents: 1999 },
];

/** Crypto payments are credited only after this many network confirmations. */
export const CRYPTO_CONFIRMATIONS = 3;

export const packBySku = (sku: string): SealPack | undefined => SEAL_PACKS.find((p) => p.sku === sku);

/** The smallest pack that covers `missing` Seals; the biggest one if nothing is enough. */
export const smallestPackFor = (missing: number): SealPack =>
  SEAL_PACKS.find((p) => p.seals >= missing) ?? SEAL_PACKS[SEAL_PACKS.length - 1];

/** Price of a number of Seals in US cents, at the rate of the 2 800 pack ($9.99). */
export const sealsToUsdCents = (seals: number): number => Math.round((seals * 999) / 2800);

export type LedgerReason = "pack" | "item" | "mission" | "rank" | "refund" | "admin";

export type PaymentProvider = "paddle" | "nowpayments";
export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

/** Agency+ (stage C4): plans and what they unlock. Prices come from here, not from the screens. */
export interface SubscriptionPlan {
  id: string;
  months: number;
  usdCents: number;
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  { id: "plus_month", months: 1, usdCents: 399 },
  { id: "plus_year", months: 12, usdCents: 2999 },
];

/** Academy teacher plans (stage C): $6 a month or $48 a year; the "school" plan is sold by invoice, not here. */
export const ACADEMY_PLANS: SubscriptionPlan[] = [
  { id: "academy_month", months: 1, usdCents: 600 },
  { id: "academy_year", months: 12, usdCents: 4800 },
];

export const isAcademyPlan = (id: string): boolean => ACADEMY_PLANS.some((p) => p.id === id);

/** Any plan the checkout can sell. */
export const planById = (id: string): SubscriptionPlan | undefined =>
  SUBSCRIPTION_PLANS.find((p) => p.id === id) ?? ACADEMY_PLANS.find((p) => p.id === id);

/** Agency+ rooms seat up to this many players; the free limit is `FREE_ROOM_PLAYERS`. */
export const PLUS_ROOM_PLAYERS = 24;
export const FREE_ROOM_PLAYERS = 12;
/** Free rooms have up to two squads (12 players); three or four squads need Agency+. */
export const FREE_MAX_TEAMS = 2;

/**
 * A subscription gives Agency+ while it is active, or until the end of the paid period after a cancellation.
 * `past_due` and `paused` do not. Cosmetics already owned stay either way (they are inventory, not a perk).
 */
export const isPlusActive = (s: { status: string; currentPeriodEnd: Date | null } | null | undefined, now = new Date()): boolean => {
  if (!s) return false;
  if (s.status === "active" || s.status === "trialing") return true;
  return s.status === "canceled" && !!s.currentPeriodEnd && s.currentPeriodEnd.getTime() > now.getTime();
};

/** Word sets (stage C4). Custom sets need Agency+ or the one-time unlock; ready packs are bought one by one. */
export const CUSTOM_SETS_KEY = "custom_sets";
/** One-time price of making your own word sets without a subscription, US cents. */
export const CUSTOM_SETS_USD_CENTS = 499;
export const MAX_CUSTOM_SETS = 20;
/** Donations (stage C5): a supporter badge, no gameplay advantages. Repeatable. */
export const SUPPORTER_KEY = "supporter";
/** Opt-in: the supporter agreed to be named on the public thank-you wall. */
export const SUPPORTER_PUBLIC_KEY = "supporter_public";
export const SUPPORTER_WALL_LIMIT = 100;
export const DONATION_TIERS_USD = [3, 5, 10] as const;
export const donationSku = (usd: number): string => `donate:${usd}`;
/** The product behind a `donate:<usd>` sku, or null when the amount is not one of the tiers. */
export const donationProduct = (sku: string): { sku: string; seals: number; usdCents: number; title: string } | null => {
  const m = /^donate:(\d+)$/.exec(sku);
  const usd = m ? Number(m[1]) : 0;
  if (!(DONATION_TIERS_USD as readonly number[]).includes(usd)) return null;
  return { sku, seals: 0, usdCents: usd * 100, title: `Support Spylingo $${usd}` };
};
export const WORDSET_SKU_PREFIX = "wordset:";

export const wordsetSku = (id: number): string => `${WORDSET_SKU_PREFIX}${id}`;
/** The set id in a `wordset:<id>` sku, or null. */
export const wordsetIdFromSku = (sku: string): number | null => {
  if (!sku.startsWith(WORDSET_SKU_PREFIX)) return null;
  const n = Number(sku.slice(WORDSET_SKU_PREFIX.length));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** What a payment buys when it is not a Seal pack. `seals` is 0 for these. */
export interface Product {
  sku: string;
  seals: number;
  usdCents: number;
  title?: string;
}
