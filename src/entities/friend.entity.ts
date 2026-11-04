import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { UserEntity } from "./user.entity";

@Entity()
export class FriendEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => UserEntity, (user) => user.id, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user" })
  user: number;

  @ManyToOne(() => UserEntity, (user) => user.id, { onDelete: "CASCADE" })
  @JoinColumn({ name: "friend" })
  friend: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
