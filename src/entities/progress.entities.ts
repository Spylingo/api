import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

/** One XP award. `(userId, eventKey)` is unique: a repeated event never pays twice. */
@Entity()
@Unique("UQ_user_xp_event", ["userId", "eventKey"])
export class UserXpEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 120 })
  eventKey: string;

  @Column({ type: "varchar", length: 30 })
  kind: string;

  @Column({ type: "integer" })
  amount: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

/** Progress of one achievement of a player. */
@Entity()
@Unique("UQ_user_achievement", ["userId", "key"])
export class UserAchievementEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 40 })
  key: string;

  @Column({ type: "integer", default: 0 })
  progress: number;

  @Column({ type: "timestamp", nullable: true })
  unlockedAt?: Date | null;
}

/** A daily or weekly mission of a player for one period (`day` or Monday of the week). */
@Entity()
@Unique("UQ_user_mission", ["userId", "periodKey", "missionKey"])
export class UserMissionEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 12 })
  periodKey: string;

  @Column({ type: "varchar", length: 40 })
  missionKey: string;

  @Column({ type: "integer", default: 0 })
  progress: number;

  @Column({ type: "timestamp", nullable: true })
  completedAt?: Date | null;

  /** Seals coins earned; credited to the wallet when the shop arrives (C3). */
  @Column({ type: "integer", default: 0 })
  coins: number;
}

/** Words guessed / missed per language, for the language progress table. */
@Entity()
@Unique("UQ_user_language", ["userId", "languageId"])
export class UserLanguageStatEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "integer" })
  languageId: number;

  @Column({ type: "integer", default: 0 })
  guessed: number;

  @Column({ type: "integer", default: 0 })
  missed: number;
}

/** "My dictionary": words of the player's squad that stayed closed (Agent-coach list). */
@Entity()
@Unique("UQ_user_word", ["userId", "key"])
export class UserWordEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  /** the word in the room's language, lower-cased: the same word is stored once per player */
  @Column({ type: "varchar", length: 120 })
  key: string;

  @Column({ type: "jsonb" })
  texts: { l: number; t: string }[];

  /** Leitner box of the spaced repetition: 0 = new or forgotten */
  @Column({ type: "integer", default: 0 })
  box: number;

  /** when the word is due for the next repetition */
  @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  dueAt: Date;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
