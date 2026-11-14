import { createHmac, timingSafeEqual } from "crypto";
import { HttpException, HttpStatus } from "@nestjs/common";

import { CRYPTO_CONFIRMATIONS } from "../economy.rules";
import {
  CheckoutArgs,
  CheckoutResult,
  FetchFn,
  header,
  PaymentProviderPort,
  WebhookEvent,
  WebhookSignatureError,
} from "./payment-provider";

export interface NowPaymentsConfig {
  apiKey: string;
  ipnSecret: string;
  apiUrl: string;
  /** public URL of `POST /payments/webhook/nowpayments` */
  ipnUrl: string;
  /** stablecoin codes the player may pick (USDC / USDT on a network) */
  currencies: string[];
}

/** NOWPayments signs the JSON with its keys sorted at every level. */
export const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]))
      : v;

/** Stablecoins (USDC / USDT) through NOWPayments: the player gets an address and an exact amount. */
export class NowPaymentsProvider implements PaymentProviderPort {
  readonly name = "nowpayments" as const;

  constructor(
    private readonly cfg: NowPaymentsConfig,
    private readonly http: FetchFn = fetch as unknown as FetchFn,
  ) {}

  async createCheckout({ userId, pack, payCurrency }: CheckoutArgs): Promise<CheckoutResult> {
    if (!this.cfg.apiKey) throw new HttpException({ message: "PROVIDER_NOT_CONFIGURED", code: "PROVIDER_NOT_CONFIGURED" }, HttpStatus.SERVICE_UNAVAILABLE);
    if (!payCurrency || !this.cfg.currencies.includes(payCurrency)) {
      throw new HttpException({ message: "BAD_CURRENCY", code: "BAD_CURRENCY", allowed: this.cfg.currencies }, HttpStatus.BAD_REQUEST);
    }
    const res = await this.http(`${this.cfg.apiUrl}/payment`, {
      method: "POST",
      headers: { "x-api-key": this.cfg.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        price_amount: pack.usdCents / 100,
        price_currency: "usd",
        pay_currency: payCurrency,
        order_id: `${userId}:${pack.sku}`,
        order_description: pack.seals ? `Spylingo ${pack.seals} Seals` : `Spylingo ${pack.title ?? pack.sku}`,
        ipn_callback_url: this.cfg.ipnUrl,
      }),
    });
    const b = await res.json();
    if (!res.ok || !b?.payment_id) {
      throw new HttpException({ message: "PROVIDER_ERROR", code: "PROVIDER_ERROR" }, HttpStatus.BAD_GATEWAY);
    }
    return {
      externalId: String(b.payment_id),
      crypto: {
        address: b.pay_address,
        amount: Number(b.pay_amount),
        currency: b.pay_currency,
        expiresAt: b.expiration_estimate_date,
      },
    };
  }

  /**
   * `x-nowpayments-sig` = HMAC-SHA512(ipn secret, JSON of the body with sorted keys).
   * `finished` means the gateway has the required confirmations, so it is booked as 3 confirmations;
   * `partially_paid` (underpayment) and the in-between states stay pending: refunds are manual.
   */
  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): WebhookEvent | null {
    const sig = header(headers, "x-nowpayments-sig");
    if (!this.cfg.ipnSecret || !sig) throw new WebhookSignatureError("missing signature");
    let body: { payment_id?: string | number; payment_status?: string };
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new WebhookSignatureError("bad body");
    }
    const expected = createHmac("sha512", this.cfg.ipnSecret).update(JSON.stringify(sortKeys(body))).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookSignatureError("bad signature");

    if (body.payment_id === undefined) return null;
    const externalId = String(body.payment_id);
    switch (body.payment_status) {
      case "finished":
        return { externalId, status: "paid", confirmations: CRYPTO_CONFIRMATIONS };
      case "failed":
      case "expired":
        return { externalId, status: "failed" };
      default:
        return { externalId, status: "pending" };
    }
  }
}
