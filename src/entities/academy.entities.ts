import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

/** A teacher's Academy plan; a row appears with the first class (free until a subscription says otherwise). */
@Entity()
export class AcademyTeacherEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 10, default: "free" })
  plan: "free" | "academy" | "school";

  @Column({ type: "timestamp", nullable: true })
  planUntil?: Date | null;
}

/** Words for classes: `[{ w, t, topic? }]`, validated in the service. */
@Entity()
export class AcademyWordListEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  teacherId: number;

  @Column({ type: "varchar", length: 80 })
  name: string;

  @Column({ type: "varchar", length: 4, nullable: true })
  level?: string | null;

  /** language of the board and of the translations, as language codes (`en`, `uk`, …) */
  @Column({ type: "varchar", length: 8 })
  language: string;

  @Column({ type: "varchar", length: 8 })
  translation: string;

  @Column({ type: "jsonb" })
  words: { w: string; t: string; topic?: string }[];

  /** set when the list is shared with the school's department: every teacher of the school sees it */
  @Column({ type: "integer", nullable: true })
  schoolId?: number | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

@Entity()
export class AcademyClassEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  teacherId: number;

  @Column({ type: "varchar", length: 60 })
  name: string;

  /** 6 characters, unique; students type it to join */
  @Index({ unique: true })
  @Column({ type: "varchar", length: 6 })
  code: string;

  @Column({ type: "varchar", length: 8 })
  language: string;

  @Column({ type: "varchar", length: 8 })
  translation: string;

  /** default game mode of the class: translator or coop */
  @Column({ type: "varchar", length: 12, default: "translator" })
  mode: string;

  @Column({ type: "integer", nullable: true })
  wordListId?: number | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

/**
 * A student: only what the teacher typed (first name + first letter of the surname) and a
 * call sign the student picks. No email, no birth date, no contacts. Deleted with the class.
 */
@Entity()
export class AcademyStudentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  classId: number;

  @ManyToOne(() => AcademyClassEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "classId" })
  class?: AcademyClassEntity;

  @Column({ type: "varchar", length: 40 })
  name: string;

  @Column({ type: "varchar", length: 40, nullable: true })
  nick?: string | null;

  @Column({ type: "varchar", length: 80 })
  pinHash: string;

  @Column({ type: "integer", default: 0 })
  pinFails: number;

  /** 5 wrong PINs: the student can only get back in after the teacher resets the PIN */
  @Column({ type: "boolean", default: false })
  locked: boolean;

  /** the hidden guest user the student plays as (created with the call sign) */
  @Index()
  @Column({ type: "integer", nullable: true })
  userId?: number | null;

  @Column({ type: "timestamp", nullable: true })
  lastLoginAt?: Date | null;
}

/** The weekly mission of a class: play `target` operations with the class word list. */
@Entity()
@Unique("UQ_academy_mission", ["classId", "weekKey"])
export class AcademyMissionEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  classId: number;

  @ManyToOne(() => AcademyClassEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "classId" })
  class?: AcademyClassEntity;

  /** Monday of the week (`YYYY-MM-DD`) */
  @Column({ type: "varchar", length: 10 })
  weekKey: string;

  @Column({ type: "integer", nullable: true })
  wordListId?: number | null;

  @Column({ type: "varchar", length: 12, default: "translator" })
  mode: string;

  @Column({ type: "integer", default: 3 })
  target: number;
}

/** One finished lesson game of a class; `(classId, gameKey)` is unique so a game is counted once. */
@Entity()
@Unique("UQ_academy_game", ["classId", "gameKey"])
export class AcademyGameEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  classId: number;

  @ManyToOne(() => AcademyClassEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "classId" })
  class?: AcademyClassEntity;

  @Column({ type: "varchar", length: 60 })
  gameKey: string;

  @Column({ type: "integer", nullable: true })
  wordListId?: number | null;

  @Column({ type: "varchar", length: 12 })
  mode: string;

  @Column({ type: "integer", default: 0 })
  guessed: number;

  @Column({ type: "integer", default: 0 })
  missed: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  playedAt: Date;
}

/** What one student did in one game; removed with the student. */
@Entity()
export class AcademyGameStudentEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  gameId: number;

  @ManyToOne(() => AcademyGameEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "gameId" })
  game?: AcademyGameEntity;

  @Index()
  @Column({ type: "integer" })
  studentId: number;

  @Column({ type: "integer", default: 0 })
  guessed: number;

  @Column({ type: "integer", default: 0 })
  missed: number;
}

/** How a class does with each word: opened by the squad (guessed) or left closed (missed). No student data. */
@Entity()
@Unique("UQ_academy_word_stat", ["classId", "wordKey"])
export class AcademyWordStatEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  classId: number;

  @ManyToOne(() => AcademyClassEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "classId" })
  class?: AcademyClassEntity;

  @Column({ type: "varchar", length: 120 })
  wordKey: string;

  @Column({ type: "jsonb" })
  texts: { l: number; t: string }[];

  @Column({ type: "integer", default: 0 })
  guessed: number;

  @Column({ type: "integer", default: 0 })
  missed: number;
}
