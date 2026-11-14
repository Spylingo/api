import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from "typeorm";

/** A permanent group of players ("Company") owned by an Agency+ subscriber; members need no subscription. */
@Entity()
export class CompanyEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  ownerId: number;

  @Column({ type: "varchar", length: 60 })
  name: string;

  /** The invitation link carries this code; the owner can replace it. */
  @Column({ type: "varchar", length: 24, unique: true })
  inviteCode: string;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

@Entity()
@Unique("UQ_company_member", ["companyId", "userId"])
export class CompanyMemberEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  companyId: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  joinedAt: Date;
}

/** One finished game in a room created "for the company". `(companyId, gameKey)` is unique: a game counts once. */
@Entity()
@Unique("UQ_company_game", ["companyId", "gameKey"])
export class CompanyGameEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  companyId: number;

  @Column({ type: "varchar", length: 80 })
  gameKey: string;

  @Column({ type: "varchar", length: 20 })
  mode: string;

  @Column({ type: "integer", default: 2 })
  teamsCount: number;

  @Column({ type: "integer", default: 0 })
  agents: number;

  @Column({ type: "integer", default: 0 })
  durationSec: number;

  /** winning squad id (`red|blue|green|purple`) or null (co-op defeat, abandoned) */
  @Column({ type: "varchar", length: 10, nullable: true })
  winner: string | null;

  @Column({ type: "varchar", length: 20, nullable: true })
  reason: string | null;

  /** Traps opened in this game */
  @Column({ type: "integer", default: 0 })
  traps: number;

  /** Own words found / all own words of every squad */
  @Column({ type: "integer", default: 0 })
  found: number;

  @Column({ type: "integer", default: 0 })
  total: number;

  /** `[{ w: "word", f: 1|0 }]` — squad words and whether they were found, for the "hard words" list */
  @Column({ type: "jsonb", default: () => "'[]'" })
  words: { w: string; f: 0 | 1 }[];

  @Index()
  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  endedAt: Date;
}

@Entity()
@Unique("UQ_company_game_player", ["gameId", "userId"])
export class CompanyGamePlayerEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  gameId: number;

  @Index()
  @Column({ type: "integer" })
  companyId: number;

  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 10 })
  team: string;

  @Column({ type: "varchar", length: 10 })
  role: string;

  @Column({ type: "boolean", default: false })
  won: boolean;

  /** Handler: words of the squad found under his clues / words promised in them */
  @Column({ type: "integer", default: 0 })
  clueFound: number;

  @Column({ type: "integer", default: 0 })
  clueCount: number;

  /** Squad words found / squad words (for the agent's accuracy) */
  @Column({ type: "integer", default: 0 })
  teamFound: number;

  @Column({ type: "integer", default: 0 })
  teamTotal: number;
}
