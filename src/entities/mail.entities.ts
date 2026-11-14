import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from "typeorm";

/** A conversation in the admin "Inbox": letters grouped by In-Reply-To / References. */
@Entity()
export class MailThreadEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 300, default: "" })
  subject: string;

  @Index()
  @Column({ type: "varchar", length: 255 })
  peerEmail: string;

  @Column({ type: "integer", nullable: true })
  peerUserId?: number | null;

  /** school | support | bounce */
  @Column({ type: "varchar", length: 10, default: "support" })
  label: "school" | "support" | "bounce";

  /** new | answered | archived | spam */
  @Column({ type: "varchar", length: 10, default: "new" })
  status: "new" | "answered" | "archived" | "spam";

  @Index()
  @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  lastAt: Date;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

@Entity()
@Unique("UQ_mail_message_resend", ["resendEmailId"])
export class MailMessageEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  threadId: number;

  /** in | out */
  @Column({ type: "varchar", length: 3 })
  direction: "in" | "out";

  /** unique: makes the webhook idempotent */
  @Column({ type: "varchar", length: 80, nullable: true })
  resendEmailId?: string | null;

  @Column({ type: "varchar", length: 400, nullable: true })
  messageId?: string | null;

  @Column({ type: "varchar", length: 255 })
  from: string;

  @Column({ type: "varchar", length: 255 })
  to: string;

  @Column({ type: "varchar", length: 300, default: "" })
  subject: string;

  @Column({ type: "text", nullable: true })
  html?: string | null;

  @Column({ type: "text", nullable: true })
  text?: string | null;

  /** sent | delivered | bounced | complained (outgoing); null for incoming */
  @Column({ type: "varchar", length: 12, nullable: true })
  deliveryStatus?: string | null;

  /** admin user id who replied (outgoing) */
  @Column({ type: "integer", nullable: true })
  authorId?: number | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

@Entity()
export class MailAttachmentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  messageId: number;

  @Column({ type: "varchar", length: 255 })
  name: string;

  @Column({ type: "varchar", length: 120 })
  contentType: string;

  @Column({ type: "integer", default: 0 })
  size: number;

  /** path in our own storage (Resend links are temporary) */
  @Column({ type: "varchar", length: 500 })
  path: string;
}

@Entity()
export class MailCampaignEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 300 })
  subject: string;

  @Column({ type: "varchar", length: 300, default: "" })
  preheader: string;

  @Column({ type: "text" })
  body: string;

  /** service (no unsubscribe) | news (only for newsOptIn) */
  @Column({ type: "varchar", length: 10, default: "service" })
  kind: "service" | "news";

  /** filter: { mode: "users"|"group"|"all", userIds?, group?, lang?, active? } */
  @Column({ type: "jsonb", default: () => "'{}'" })
  audience: Record<string, unknown>;

  @Column({ type: "timestamp", nullable: true })
  scheduledAt?: Date | null;

  @Column({ type: "timestamp", nullable: true })
  sentAt?: Date | null;

  /** draft | scheduled | sending | sent */
  @Column({ type: "varchar", length: 10, default: "draft" })
  status: "draft" | "scheduled" | "sending" | "sent";

  @Column({ type: "integer", default: 0 })
  total: number;

  @Column({ type: "integer", default: 0 })
  delivered: number;

  @Column({ type: "integer", default: 0 })
  opened: number;

  @Column({ type: "integer", default: 0 })
  bounced: number;

  @Column({ type: "integer", nullable: true })
  authorId?: number | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
