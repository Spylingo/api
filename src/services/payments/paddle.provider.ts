import { createHmac, timingSafeEqual } from "crypto";
import { HttpException, HttpStatus } from "@nestjs/common";

import {
  CheckoutArgs,
  CheckoutResult,
  FetchFn,
  header,
  PaymentProviderPort,
  SubscriptionEvent,
  WebhookEvent,
  WebhookSignatureError,
} from "./payment-provider";

export interface PaddleConfig {
  apiKey: string;
  webhookSecret: string;
  /** `https://api.paddle.com` or `https://sandbox-api.paddle.com` */
  apiUrl: string;
  /** Seal pack sku -> Paddle price id (created in the Paddle dashboard) */
  priceIds: Record<string, string>;
  /** Agency+ plan id (`plus_month`, `plus_year`) -> Paddle recurring price id */
  /** Paddle product id under which one-time word products are billed with a price made on the fly */
  wordsProductId?: string;
  planPriceIds?: Record<string, string>;
}

/** Tolerance for the webhook timestamp, seconds. */
const TOLERANCE = 5 * 60;

/** Cards, Apple Pay, Google Pay through Paddle (merchant of record: they take the card and the taxes). */
export class PaddleProvider implements PaymentProviderPort {
  readonly name = "paddle" as const;

  constructor(
    private readonly cfg: PaddleConfig,
    private readonly http: FetchFn = fetch as unknown as FetchFn,
  ) {}

  async createCheckout({ userId, pack }: CheckoutArgs): Promise<CheckoutResult> {
    const notReady = () => new HttpException({ message: "PROVIDER_NOT_CONFIGURED", code: "PROVIDER_NOT_CONFIGURED" }, HttpStatus.SERVICE_UNAVAILABLE);
    let item: Record<string, unknown>;
    if (pack.seals > 0) {
      const priceId = this.cfg.priceIds[pack.sku];
      if (!this.cfg.apiKey || !priceId) throw notReady();
      item = { price_id: priceId, quantity: 1 };
    } else {
      // word packs: the price comes from the admin panel, so it is created inline for the transaction
      if (!this.cfg.apiKey || !this.cfg.wordsProductId) throw notReady();
      item = {
        quantity: 1,
        price: {
          description: pack.title ?? pack.sku,
          unit_price: { amount: String(pack.usdCents), currency_code: "USD" },
          product_id: this.cfg.wordsProductId,
        },
      };
    }
    const res = await this.http(`${this.cfg.apiUrl}/transactions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [item],
        custom_data: { userId, sku: pack.sku },
      }),
    });
    const body = await res.json();
    if (!res.ok || !body?.data?.id) {
      throw new HttpException({ message: "PROVIDER_ERROR", code: "PROVIDER_ERROR" }, HttpStatus.BAD_GATEWAY);
    }
    return { externalId: body.data.id, url: body.data.checkout?.url };
  }

  /** `Paddle-Signature: ts=<unix>;h1=<hex>`, where h1 = HMAC-SHA256(secret, "<ts>:<raw body>"). Returns the parsed body. */
  private verify(rawBody: string, headers: Record<string, string | string[] | undefined>): any {
    const parts = Object.fromEntries(
      header(headers, "paddle-signature")
        .split(";")
        .map((p) => p.split("=") as [string, string]),
    );
    const ts = Number(parts.ts);
    if (!this.cfg.webhookSecret || !ts || !parts.h1) throw new WebhookSignatureError("missing signature");
    if (Math.abs(Date.now() / 1000 - ts) > TOLERANCE) throw new WebhookSignatureError("stale signature");
    const expected = createHmac("sha256", this.cfg.webhookSecret).update(`${ts}:${rawBody}`).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(parts.h1);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError("bad signature");
    return JSON.parse(rawBody);
  }

  /** Opens a hosted checkout for a recurring Agency+ plan. The subscription inherits `custom_data`. */
  async createSubscriptionCheckout(userId: number, plan: string): Promise<{ url?: string }> {
    const priceId = this.cfg.planPriceIds?.[plan];
    if (!this.cfg.apiKey || !priceId) throw new HttpException({ message: "PROVIDER_NOT_CONFIGURED", code: "PROVIDER_NOT_CONFIGURED" }, HttpStatus.SERVICE_UNAVAILABLE);
    const res = await this.http(`${this.cfg.apiUrl}/transactions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ price_id: priceId, quantity: 1 }],
        custom_data: { userId, plan, kind: "subscription" },
      }),
    });
    const body = await res.json();
    if (!res.ok || !body?.data?.id) throw new HttpException({ message: "PROVIDER_ERROR", code: "PROVIDER_ERROR" }, HttpStatus.BAD_GATEWAY);
    return { url: body.data.checkout?.url };
  }

  /** Verified `subscription.*` event reduced to what the subscription service needs; `null` for anything else. */
  parseSubscriptionEvent(rawBody: string, headers: Record<string, string | string[] | undefined>): SubscriptionEvent | null {
    const event = this.verify(rawBody, headers);
    if (!String(event.event_type ?? "").startsWith("subscription.")) return null;
    const d = event.data ?? {};
    const userId = Number(d.custom_data?.userId);
    if (!d.id || !userId) return null;
    const planByPrice = Object.fromEntries(Object.entries(this.cfg.planPriceIds ?? {}).map(([plan, id]) => [id, plan]));
    const plan = d.custom_data?.plan ?? planByPrice[d.items?.[0]?.price?.id];
    if (!plan) return null;
    const ends = d.current_billing_period?.ends_at ?? d.scheduled_change?.effective_at;
    return {
      externalId: d.id,
      userId,
      plan,
      status: event.event_type === "subscription.canceled" ? "canceled" : String(d.status ?? "active"),
      cancelAtPeriodEnd: d.scheduled_change?.action === "cancel",
      currentPeriodEnd: ends ? new Date(ends) : null,
    };
  }

  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): WebhookEvent | null {
    const event = this.verify(rawBody, headers) as { event_type?: string; data?: { id?: string; custom_data?: { kind?: string } } };
    const externalId = event.data?.id;
    // the first charge of a subscription is handled through `subscription.*`, there is no Seal payment to settle
    if (!externalId || event.data?.custom_data?.kind === "subscription") return null;
    switch (event.event_type) {
      case "transaction.completed":
        return { externalId, status: "paid" };
      case "transaction.payment_failed":
      case "transaction.canceled":
        return { externalId, status: "failed" };
      default:
        return null;
    }
  }
}
