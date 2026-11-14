import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

/** Cached balance of Seals; the truth is the sum of the ledger, both change in one transaction. */
@Entity()
export class WalletEntity {
  @PrimaryColumn({ type: "integer" })
  userId: number;

  @Column({ type: "integer", default: 0 })
  balance: number;
}

/** Every change of a balance is a row. Never edited or deleted; `refKey` makes a credit idempotent. */
@Entity()
export class LedgerEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "integer" })
  delta: number;

  @Column({ type: "integer" })
  balanceAfter: number;

  @Column({ type: "varchar", length: 20 })
  reason: string;

  /** What caused it (`payment:12`, `item:3:7`, `mission:…`); unique, so a repeat never pays twice. */
  @Column({ type: "varchar", length: 120, unique: true })
  refKey: string;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

/** A thing in the shop. Cosmetic only. */
@Entity()
export class ItemEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 60, unique: true })
  sku: string;

  @Column({ type: "varchar", length: 10 })
  slot: string;

  /** Display name (shown as is; translations live in the client by `sku`). */
  @Column({ type: "varchar", length: 80 })
  name: string;

  @Column({ type: "integer" })
  priceSeals: number;

  @Column({ type: "boolean", default: true })
  active: boolean;

  @Column({ type: "integer", default: 0 })
  sort: number;

  @Column({ type: "jsonb", default: () => "'{}'" })
  meta: Record<string, unknown>;
}

@Entity()
@Unique("UQ_user_item", ["userId", "itemId"])
export class UserItemEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "integer" })
  itemId: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  acquiredAt: Date;
}

@Entity()
@Unique("UQ_equipped_slot", ["userId", "slot"])
export class EquippedSlotEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 10 })
  slot: string;

  @Column({ type: "integer" })
  itemId: number;
}

/** Purchase history: an item bought for Seals. */
@Entity()
export class PurchaseEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "integer" })
  itemId: number;

  @Column({ type: "integer" })
  price: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

/** Real money in: a Seal pack paid by card or crypto. Credited to the ledger only once `paid`. */
@Entity()
@Unique("UQ_payment_external", ["provider", "externalId"])
export class PaymentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 20 })
  provider: string;

  /** The provider's id of the payment/transaction; unique per provider. */
  @Column({ type: "varchar", length: 120 })
  externalId: string;

  @Column({ type: "varchar", length: 40 })
  sku: string;

  @Column({ type: "integer" })
  seals: number;

  @Column({ type: "integer" })
  amountCents: number;

  @Column({ type: "varchar", length: 8, default: "USD" })
  currency: string;

  @Column({ type: "varchar", length: 12, default: "pending" })
  status: string;

  @Column({ type: "integer", default: 0 })
  confirmations: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;

  @Column({ type: "timestamp", nullable: true })
  paidAt?: Date | null;
}

/** Agency+ subscription (one row per Paddle subscription). Active until `currentPeriodEnd` even after a cancellation. */
@Entity()
@Unique(["provider", "externalId"])
export class SubscriptionEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 20 })
  provider: string;

  @Column({ type: "varchar", length: 120 })
  externalId: string;

  @Column({ type: "varchar", length: 20 })
  plan: string;

  /** Paddle status: active | trialing | past_due | paused | canceled */
  @Column({ type: "varchar", length: 20 })
  status: string;

  @Column({ type: "boolean", default: false })
  cancelAtPeriodEnd: boolean;

  @Column({ type: "timestamp", nullable: true })
  currentPeriodEnd: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  updatedAt: Date;
}
