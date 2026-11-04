import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from "typeorm";
import { RoomEntity } from "./room.entity";
import { RoomWordsEntity } from "./room-words.entity";
import { PlayerEntity } from "./player.entity";

@Entity()
export class TeamEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 20 })
  color: string;

  @ManyToOne(() => RoomEntity, (room) => room.teams, { onDelete: "CASCADE" })
  @JoinColumn({ name: "room" })
  room: number;

  @OneToMany(() => RoomWordsEntity, (room_words) => room_words.team)
  roomWords: RoomWordsEntity[];

  @OneToMany(() => PlayerEntity, (players) => players.team, {
    onDelete: "CASCADE",
  })
  players: PlayerEntity[];

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
