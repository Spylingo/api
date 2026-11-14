import { HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";

import { EconomyService } from "./economy.service";
import { SubscriptionService } from "./subscription.service";
import { WordSetService } from "./word-set.service";
import { donationProduct, DONATION_TIERS_USD, CUSTOM_SETS_KEY, CUSTOM_SETS_USD_CENTS, isAcademyPlan, packBySku, PaymentProvider, planById, Product } from "./economy.rules";
import { NowPaymentsProvider } from "./payments/nowpayments.provider";
import { PaddleProvider } from "./payments/paddle.provider";
import { PaymentProviderPort, WebhookSignatureError } from "./payments/payment-provider";

const env = (k: string, d = "") => process.env[k] ?? d;

const json = <T>(raw: string, fallback: T): T => {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

/** Starts payments at a provider and turns its webhooks into Seals. */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger("PaymentsService");
  private readonly paddle: PaddleProvider;
  private readonly providers: Record<PaymentProvider, PaymentProviderPort>;

  constructor(
    private readonly economy: EconomyService,
    private readonly subscriptions: SubscriptionService,
    private readonly wordSets: WordSetService,
  ) {
    this.paddle = new PaddleProvider({
        apiKey: env("PADDLE_API_KEY"),
        webhookSecret: env("PADDLE_WEBHOOK_SECRET"),
        apiUrl: env("PADDLE_API_URL", "https://sandbox-api.paddle.com"),
        priceIds: json(env("PADDLE_PRICE_IDS", "{}"), {}),
        wordsProductId: env("PADDLE_WORDS_PRODUCT_ID"),
        planPriceIds: json(env("PADDLE_PLAN_PRICE_IDS", "{}"), {}),
      });
    this.providers = {
      paddle: this.paddle,
      nowpayments: new NowPaymentsProvider({
        apiKey: env("NOWPAYMENTS_API_KEY"),
        ipnSecret: env("NOWPAYMENTS_IPN_SECRET"),
        apiUrl: env("NOWPAYMENTS_API_URL", "https://api.nowpayments.io/v1"),
        ipnUrl: env("NOWPAYMENTS_IPN_URL", "http://localhost:4000/payments/webhook/nowpayments"),
        currencies: env("NOWPAYMENTS_CURRENCIES", "usdttrc20,usdterc20,usdtbsc,usdcerc20,usdcmatic,usdcsol,usdcbase")
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean),
      }),
    };
  }

  provider(name: string): PaymentProviderPort {
    const p = this.providers[name as PaymentProvider];
    if (!p) throw new HttpException({ message: "BAD_PROVIDER", code: "BAD_PROVIDER" }, HttpStatus.BAD_REQUEST);
    return p;
  }

  /** A Seal pack, a word pack for sale, or the custom-sets unlock. */
  private async product(sku: string): Promise<Product | null> {
    const pack = packBySku(sku);
    if (pack) return pack;
    if (sku === CUSTOM_SETS_KEY) return { sku, seals: 0, usdCents: CUSTOM_SETS_USD_CENTS, title: "Custom word sets" };
    return donationProduct(sku) ?? this.wordSets.productForSku(sku);
  }

  /** Donation tiers and whether the player already wears the supporter badge. */
  async support(userId: number) {
    return {
      tiers: DONATION_TIERS_USD,
      supporter: await this.economy.isSupporter(userId),
      public: await this.economy.isSupporterPublic(userId),
    };
  }

  async setSupportPublic(userId: number, on: boolean) {
    return { public: await this.economy.setSupporterPublic(userId, on) };
  }

  supportWall() {
    return this.economy.supporterWall();
  }

  private async alreadyHas(userId: number, sku: string): Promise<boolean> {
    if (sku === CUSTOM_SETS_KEY) return this.wordSets.canCustom(userId);
    const id = Number(sku.split(":")[1]);
    return this.wordSets.ownsPack(userId, id);
  }

  /** The player picked a pack and a way to pay. Adults only; nothing is created at the provider otherwise. */
  async checkout(userId: number, providerName: string, sku: string, payCurrency?: string) {
    const provider = this.provider(providerName);
    const product = await this.product(sku);
    if (!product) throw new HttpException({ message: "PACK_NOT_FOUND", code: "PACK_NOT_FOUND" }, HttpStatus.NOT_FOUND);
    if (!(await this.economy.adultConfirmed(userId))) {
      throw new HttpException({ message: "ADULT_REQUIRED", code: "ADULT_REQUIRED" }, HttpStatus.FORBIDDEN);
    }
    if (product.seals === 0 && !donationProduct(sku) && (await this.alreadyHas(userId, product.sku))) {
      throw new HttpException({ message: "ALREADY_OWNED", code: "ALREADY_OWNED" }, HttpStatus.CONFLICT);
    }
    const res = await provider.createCheckout({ userId, pack: product, payCurrency });
    await this.economy.createPayment(userId, provider.name, res.externalId, product);
    return { provider: provider.name, sku: product.sku, seals: product.seals, amountCents: product.usdCents, ...res };
  }

  /** Agency+ checkout (cards only, adults only). Access starts when Paddle reports the subscription. */
  async subscribe(userId: number, planId: string) {
    if (!planById(planId)) throw new HttpException({ message: "PLAN_NOT_FOUND", code: "PLAN_NOT_FOUND" }, HttpStatus.NOT_FOUND);
    if (!(await this.economy.adultConfirmed(userId))) {
      throw new HttpException({ message: "ADULT_REQUIRED", code: "ADULT_REQUIRED" }, HttpStatus.FORBIDDEN);
    }
    const academy = isAcademyPlan(planId);
    if (academy ? await this.subscriptions.hasAcademy(userId) : await this.subscriptions.isPlus(userId)) {
      throw new HttpException({ message: "ALREADY_SUBSCRIBED", code: "ALREADY_SUBSCRIBED" }, HttpStatus.CONFLICT);
    }
    return this.paddle.createSubscriptionCheckout(userId, planId);
  }

  /** A webhook arrived. Bad signature -> 401; unknown payment -> 404 so the provider retries; anything else -> 200. */
  async webhook(providerName: string, rawBody: string, headers: Record<string, string | string[] | undefined>) {
    const provider = this.provider(providerName);
    if (provider.name === "paddle") {
      try {
        const sub = this.paddle.parseSubscriptionEvent(rawBody, headers);
        if (sub) return { ok: true, ...(await this.subscriptions.apply("paddle", sub)) };
      } catch (e) {
        if (e instanceof WebhookSignatureError) {
          this.logger.warn(`paddle webhook rejected: ${e.message}`);
          throw new HttpException({ message: "BAD_SIGNATURE", code: "BAD_SIGNATURE" }, HttpStatus.UNAUTHORIZED);
        }
        throw e;
      }
    }
    let event;
    try {
      event = provider.parseWebhook(rawBody, headers);
    } catch (e) {
      if (e instanceof WebhookSignatureError) {
        this.logger.warn(`${providerName} webhook rejected: ${e.message}`);
        throw new HttpException({ message: "BAD_SIGNATURE", code: "BAD_SIGNATURE" }, HttpStatus.UNAUTHORIZED);
      }
      throw e;
    }
    if (!event) return { ok: true };
    const res = await this.economy.settlePayment({ provider: provider.name, ...event });
    return { ok: true, ...res };
  }
}
