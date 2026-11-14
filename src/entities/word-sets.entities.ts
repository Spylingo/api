import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from "typeorm";

/**
 * A list of words with translations. `kind = custom`: made by a player (Agency+ or the one-time unlock).
 * `kind = pack`: a ready set sold for money; price and words are edited in the admin panel.
 */
@Entity()
export class WordSetEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 10 })
  kind: "custom" | "pack";

  @Index()
  @Column({ type: "integer", nullable: true })
  ownerId: number | null;

  @Column({ type: "varchar", length: 80 })
  name: string;

  @Column({ type: "varchar", length: 4, nullable: true })
  level: string | null;

  /** language of the board and of the translations, as language codes */
  @Column({ type: "varchar", length: 8 })
  language: string;

  @Column({ type: "varchar", length: 8 })
  translation: string;

  @Column({ type: "jsonb" })
  words: { w: string; t: string; topic?: string }[];

  /** packs only, US cents */
  @Column({ type: "integer", nullable: true })
  priceUsdCents: number | null;

  /** packs only: shown in the shop */
  @Column({ type: "boolean", default: true })
  active: boolean;

  /** packs only: Academy teachers can copy it into their lists for free */
  @Column({ type: "boolean", default: false })
  academyFree: boolean;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

/** A pack bought by a player. */
@Entity()
@Unique(["userId", "setId"])
export class UserWordPackEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "integer" })
  setId: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  acquiredAt: Date;
}

/** One-time unlocks, e.g. `custom_sets` (making your own word sets without a subscription). */
@Entity()
@Unique(["userId", "key"])
export class EntitlementEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 30 })
  key: string;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
