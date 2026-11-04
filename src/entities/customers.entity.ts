import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { UserEntity } from "./user.entity";
import { RoomEntity } from "./room.entity";

@Entity()
export class CustomersEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => RoomEntity, (room) => room.id, { onDelete: "CASCADE" })
  @JoinColumn({ name: "room" })
  room: RoomEntity;

  @ManyToOne(() => UserEntity, (user) => user.customers, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "user" })
  user: UserEntity;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
