import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { WordsEntity } from "./words.entity";
import { TeamEntity } from "./team.entity";
import { RoomEntity } from "./room.entity";
import { WordType } from "@utils/constance/room";

@Entity()
export class RoomWordsEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => WordsEntity, (word) => word.id, { eager: true })
  @JoinColumn({ name: "words" })
  words: number;

  @ManyToOne(() => TeamEntity, (team) => team.roomWords, {
    nullable: true,
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "team" })
  team?: number;

  @ManyToOne(() => RoomEntity, (room) => room.roomWords, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "room" })
  room: number;

  @Column({ type: "varchar", length: 10 })
  typeWords: WordType;

  @Column({ type: "boolean" })
  guessWord: boolean;

  /** Cipher cards are shown in this language until they are opened. */
  @Column({ type: "integer", nullable: true })
  cipherLang?: number | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
