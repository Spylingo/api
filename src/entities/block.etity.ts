import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { UserEntity } from "entities/user.entity";

@Entity()
export class BlockEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => UserEntity, (user) => user.id, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "user" })
  user: number;

  @ManyToOne(() => UserEntity, (user) => user.id, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "block" })
  block: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
