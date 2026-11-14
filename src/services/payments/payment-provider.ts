import { Product, PaymentProvider } from "../economy.rules";

export interface CheckoutArgs {
  userId: number;
  pack: Product;
  /** crypto only: the coin/network code chosen by the player */
  payCurrency?: string;
}

export interface CryptoInstructions {
  address: string;
  amount: number;
  currency: string;
  expiresAt?: string;
}

export interface CheckoutResult {
  /** The provider's id of this payment; the `payment_entity` row is keyed by it. */
  externalId: string;
  /** card: a hosted checkout page to open */
  url?: string;
  /** crypto: where and how much to send */
  crypto?: CryptoInstructions;
}

/** A webhook, verified and reduced to what the economy needs. */
export interface WebhookEvent {
  externalId: string;
  status: "pending" | "paid" | "failed";
  confirmations?: number;
}

/** A verified Paddle subscription event. */
export interface SubscriptionEvent {
  externalId: string;
  userId: number;
  plan: string;
  /** Paddle status: active | trialing | past_due | paused | canceled */
  status: string;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Date | null;
}

export class WebhookSignatureError extends Error {}

/** Common face of the two payment partners (Paddle for cards, NOWPayments for stablecoins). */
export interface PaymentProviderPort {
  readonly name: PaymentProvider;
  createCheckout(args: CheckoutArgs): Promise<CheckoutResult>;
  /** Verifies the signature and returns the event, or `null` for events we do not care about. Throws `WebhookSignatureError`. */
  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): WebhookEvent | null;
}

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<any>;
}>;

export const header = (h: Record<string, string | string[] | undefined>, name: string): string => {
  const v = h[name.toLowerCase()];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};
