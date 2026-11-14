import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from "typeorm";
import { UserEntity } from "./user.entity";
import { RoomStatus } from "@utils/constance/room";
import { CategoryWordEntity } from "./category-word.entity";
import { LanguageEntity } from "./language.entity";
import { TeamEntity } from "./team.entity";
import { RoomWordsEntity } from "./room-words.entity";

@Entity()
export class RoomEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => UserEntity, (user) => user.rooms, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "creator" })
  creator: number;

  @Column({ type: "varchar", length: 10 })
  status: RoomStatus;

  /** Academy class this room belongs to (lesson room): no stickers, only the class can join */
  @Column({ type: "integer", nullable: true })
  classId?: number | null;

  /** Company this room was created for (its games count in the company statistics) */
  @Column({ type: "integer", nullable: true })
  companyId?: number | null;

  @Column({ type: "integer" })
  countWords: number;

  @Column({ type: "integer", default: 2 })
  teamsCount: number;

  @Column({ type: "varchar", length: 12, default: "classic" })
  mode: string;

  @Column({ type: "jsonb", default: () => "'{}'" })
  modeParams: Record<string, unknown>;

  @Column({
    type: "jsonb",
    default: () =>
      `'{"trap":true,"dbl":false,"safe":false,"ciph":false,"bet":false,"part":false,"icp":false}'`,
  })
  mechanics: Record<string, boolean>;

  @ManyToOne(() => CategoryWordEntity, (category_words) => category_words.id, {
    nullable: true,
  })
  @JoinColumn({ name: "categoryWords" })
  categoryWords?: number;

  @ManyToOne(() => LanguageEntity, (languages) => languages.id, { eager: true })
  @JoinColumn({ name: "languageWords" })
  languageWords: number;

  @ManyToOne(() => LanguageEntity, (languages) => languages.id, {
    nullable: true,
    eager: true,
  })
  @JoinColumn({ name: "translationWords" })
  translationWords?: number;

  @Column({ type: "integer" })
  timeForBreak: number;

  @Column({ type: "integer" })
  timeForStart: number;

  @Column({ type: "integer" })
  timeForRound: number;

  @Column({ type: "integer" })
  timeForGuess: number;

  @Column({ type: "boolean" })
  translationCard: boolean;

  @Column({ type: "varchar", length: 6, nullable: true })
  password: string;

  @Column({ type: "boolean" })
  closeRoom: boolean;

  @Column({ type: "varchar", length: 6, unique: true })
  code: string;

  @BeforeInsert()
  generateCode() {
    this.code = Math.random().toString(36).substring(2, 8).toUpperCase();
  }

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;

  @OneToMany(() => RoomWordsEntity, (room_word) => room_word.room, {
    eager: true,
    onDelete: "CASCADE",
  })
  roomWords?: RoomWordsEntity[];

  @OneToMany(() => TeamEntity, (team) => team.room, {
    eager: true,
    onDelete: "CASCADE",
    cascade: true,
  })
  teams: TeamEntity[];
}
