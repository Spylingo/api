import { createHmac } from "crypto";
import { HttpException } from "@nestjs/common";

import { NowPaymentsProvider, sortKeys } from "./payments/nowpayments.provider";
import { PaddleProvider } from "./payments/paddle.provider";
import { WebhookSignatureError } from "./payments/payment-provider";
import { PaymentsService } from "./payments.service";
import { SEAL_PACKS } from "./economy.rules";

const paddleCfg = { apiKey: "k", webhookSecret: "whsec", apiUrl: "https://sandbox-api.paddle.com", priceIds: { seals_500: "pri_1" } };
const paddleSig = (body: string, ts = Math.floor(Date.now() / 1000), secret = "whsec") =>
  `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex")}`;

const npCfg = { apiKey: "k", ipnSecret: "ipn", apiUrl: "https://np", ipnUrl: "https://me/hook", currencies: ["usdttrc20"] };
const npSig = (body: object, secret = "ipn") => createHmac("sha512", secret).update(JSON.stringify(sortKeys(body))).digest("hex");

describe("PaddleProvider", () => {
  const p = new PaddleProvider(paddleCfg);
  const body = JSON.stringify({ event_type: "transaction.completed", data: { id: "txn_1" } });

  it("accepts a correctly signed webhook", () => {
    expect(p.parseWebhook(body, { "paddle-signature": paddleSig(body) })).toEqual({ externalId: "txn_1", status: "paid" });
  });
  it("rejects a wrong secret, a changed body, a stale timestamp and a missing header", () => {
    expect(() => p.parseWebhook(body, { "paddle-signature": paddleSig(body, undefined, "other") })).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(body + " ", { "paddle-signature": paddleSig(body) })).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(body, { "paddle-signature": paddleSig(body, Math.floor(Date.now() / 1000) - 3600) })).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(body, {})).toThrow(WebhookSignatureError);
  });
  it("maps failures and ignores other events", () => {
    const failed = JSON.stringify({ event_type: "transaction.payment_failed", data: { id: "txn_2" } });
    expect(p.parseWebhook(failed, { "paddle-signature": paddleSig(failed) })).toEqual({ externalId: "txn_2", status: "failed" });
    const other = JSON.stringify({ event_type: "customer.created", data: { id: "ctm_1" } });
    expect(p.parseWebhook(other, { "paddle-signature": paddleSig(other) })).toBeNull();
  });
  it("creates a transaction for the pack's price id and returns the checkout url", async () => {
    const http = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: { id: "txn_9", checkout: { url: "https://pay/1" } } }) });
    const res = await new PaddleProvider(paddleCfg, http).createCheckout({ userId: 7, pack: SEAL_PACKS[0] });
    expect(res).toEqual({ externalId: "txn_9", url: "https://pay/1" });
    const [url, init] = http.mock.calls[0];
    expect(url).toBe("https://sandbox-api.paddle.com/transactions");
    expect(JSON.parse(init.body)).toEqual({ items: [{ price_id: "pri_1", quantity: 1 }], custom_data: { userId: 7, sku: "seals_500" } });
  });
  it("is unavailable when not configured for the pack", async () => {
    await expect(p.createCheckout({ userId: 7, pack: SEAL_PACKS[1] })).rejects.toBeInstanceOf(HttpException);
  });
});

describe("NowPaymentsProvider", () => {
  const p = new NowPaymentsProvider(npCfg);
  const hook = (status: string, extra = {}) => ({ payment_id: 5, payment_status: status, price_amount: 1.99, nested: { b: 1, a: 2 }, ...extra });

  it("verifies the sorted-keys HMAC-SHA512 and maps statuses", () => {
    const fin = hook("finished");
    expect(p.parseWebhook(JSON.stringify(fin), { "x-nowpayments-sig": npSig(fin) })).toEqual({ externalId: "5", status: "paid", confirmations: 3 });
    const wait = hook("confirming");
    expect(p.parseWebhook(JSON.stringify(wait), { "x-nowpayments-sig": npSig(wait) })).toEqual({ externalId: "5", status: "pending" });
    const part = hook("partially_paid");
    expect(p.parseWebhook(JSON.stringify(part), { "x-nowpayments-sig": npSig(part) })?.status).toBe("pending");
    const exp = hook("expired");
    expect(p.parseWebhook(JSON.stringify(exp), { "x-nowpayments-sig": npSig(exp) })?.status).toBe("failed");
  });
  it("rejects a bad or missing signature", () => {
    const fin = hook("finished");
    expect(() => p.parseWebhook(JSON.stringify(fin), { "x-nowpayments-sig": npSig(fin, "x") })).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(JSON.stringify(fin), {})).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook("not json", { "x-nowpayments-sig": "a" })).toThrow(WebhookSignatureError);
  });
  it("asks for the exact amount in the chosen coin and only allows listed coins", async () => {
    const http = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ payment_id: 77, pay_address: "T123", pay_amount: 1.99, pay_currency: "usdttrc20", expiration_estimate_date: "2026-11-11T12:00:00Z" }),
    });
    const res = await new NowPaymentsProvider(npCfg, http).createCheckout({ userId: 7, pack: SEAL_PACKS[0], payCurrency: "usdttrc20" });
    expect(res).toEqual({ externalId: "77", crypto: { address: "T123", amount: 1.99, currency: "usdttrc20", expiresAt: "2026-11-11T12:00:00Z" } });
    expect(JSON.parse(http.mock.calls[0][1].body)).toMatchObject({ price_amount: 1.99, price_currency: "usd", pay_currency: "usdttrc20" });
    await expect(p.createCheckout({ userId: 7, pack: SEAL_PACKS[0], payCurrency: "doge" })).rejects.toBeInstanceOf(HttpException);
  });
});

describe("PaymentsService", () => {
  const economy = {
    adultConfirmed: jest.fn(),
    createPayment: jest.fn(),
    settlePayment: jest.fn(),
  };
  const wordSets = { productForSku: jest.fn(), canCustom: jest.fn(), ownsPack: jest.fn() };
  const subs = { apply: jest.fn(), isPlus: jest.fn() };
  const svc = new PaymentsService(economy as any, subs as any, wordSets as any);
  const code = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return (e as HttpException).getStatus();
    }
    return 0;
  };

  beforeEach(() => jest.resetAllMocks());

  it("does not start a payment for a non-adult account", async () => {
    economy.adultConfirmed.mockResolvedValue(false);
    expect(await code(svc.checkout(8, "paddle", "seals_500"))).toBe(403);
    expect(economy.createPayment).not.toHaveBeenCalled();
  });
  it("answers 401 to an unsigned webhook and settles nothing", async () => {
    expect(await code(svc.webhook("paddle", "{}", {}))).toBe(401);
    expect(economy.settlePayment).not.toHaveBeenCalled();
  });
  it("does not start a subscription for a non-adult, an unknown plan or an active subscriber", async () => {
    economy.adultConfirmed.mockResolvedValue(false);
    expect(await code(svc.subscribe(8, "plus_month"))).toBe(403);
    expect(await code(svc.subscribe(8, "nope"))).toBe(404);
    economy.adultConfirmed.mockResolvedValue(true);
    subs.isPlus.mockResolvedValue(true);
    expect(await code(svc.subscribe(8, "plus_month"))).toBe(409);
  });
  it("rejects an unknown provider and unknown pack", async () => {
    expect(await code(svc.checkout(7, "stripe", "seals_500"))).toBe(400);
    economy.adultConfirmed.mockResolvedValue(true);
    expect(await code(svc.checkout(7, "paddle", "seals_1"))).toBe(404);
  });
});

describe("Paddle subscriptions", () => {
  const cfg = { ...paddleCfg, planPriceIds: { plus_month: "pri_m", plus_year: "pri_y" } };
  const p = new PaddleProvider(cfg);
  const sub = (type: string, data: object) => JSON.stringify({ event_type: type, data });
  const hdr = (b: string) => ({ "paddle-signature": paddleSig(b) });

  it("maps an active subscription", () => {
    const b = sub("subscription.activated", {
      id: "sub_1", status: "active", custom_data: { userId: 5, plan: "plus_year" },
      current_billing_period: { ends_at: "2027-01-01T00:00:00Z" },
    });
    expect(p.parseSubscriptionEvent(b, hdr(b))).toEqual({
      externalId: "sub_1", userId: 5, plan: "plus_year", status: "active", cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    });
  });
  it("marks a scheduled cancellation and a canceled status; plan falls back to the price id", () => {
    const b = sub("subscription.updated", {
      id: "sub_1", status: "active", custom_data: { userId: 5 }, items: [{ price: { id: "pri_m" } }],
      scheduled_change: { action: "cancel", effective_at: "2026-12-01T00:00:00Z" },
    });
    const e = p.parseSubscriptionEvent(b, hdr(b))!;
    expect([e.plan, e.cancelAtPeriodEnd, e.currentPeriodEnd]).toEqual(["plus_month", true, new Date("2026-12-01T00:00:00Z")]);
    const c = sub("subscription.canceled", { id: "sub_1", status: "canceled", custom_data: { userId: 5, plan: "plus_month" } });
    expect(p.parseSubscriptionEvent(c, hdr(c))!.status).toBe("canceled");
  });
  it("ignores other events, rejects bad signatures, and leaves subscription transactions out of Seal payments", () => {
    const t = sub("transaction.completed", { id: "txn_1", custom_data: { userId: 5, kind: "subscription" } });
    expect(p.parseSubscriptionEvent(t, hdr(t))).toBeNull();
    expect(p.parseWebhook(t, hdr(t))).toBeNull();
    expect(() => p.parseSubscriptionEvent(t, {})).toThrow(WebhookSignatureError);
  });
  it("creates a recurring checkout with the plan price", async () => {
    const http = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: { id: "txn_2", checkout: { url: "https://pay/2" } } }) });
    expect(await new PaddleProvider(cfg, http).createSubscriptionCheckout(5, "plus_year")).toEqual({ url: "https://pay/2" });
    expect(JSON.parse(http.mock.calls[0][1].body)).toEqual({ items: [{ price_id: "pri_y", quantity: 1 }], custom_data: { userId: 5, plan: "plus_year", kind: "subscription" } });
    await expect(new PaddleProvider(paddleCfg).createSubscriptionCheckout(5, "plus_month")).rejects.toBeInstanceOf(HttpException);
  });
});
