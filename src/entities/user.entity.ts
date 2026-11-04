import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from "typeorm";
import { ImagesEntity } from "./images.entity";
import { TypeUserEntity } from "./type-user.entity";
import { CustomersEntity } from "./customers.entity";
import { RoomEntity } from "./room.entity";
import { FriendEntity } from "entities/friend.entity";

@Entity()
export class UserEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 30 })
  username: string;

  @ManyToOne(() => TypeUserEntity, (typeUser) => typeUser.id, { eager: true })
  @JoinColumn({ name: "type" })
  type: TypeUserEntity;

  @Column({ type: "varchar", length: 255 })
  password: string;

  /** sha256 of the secret a guest keeps in localStorage; null for real accounts. */
  @Column({ type: "varchar", length: 64, nullable: true, unique: true, select: false })
  guestKeyHash?: string;

  @Column({ type: "date" })
  dateRecover: Date;

  @ManyToOne(() => ImagesEntity, (image) => image.id, {
    nullable: true,
    eager: true,
    orphanedRowAction: "nullify",
    cascade: true,
  })
  @JoinColumn({ name: "avatar" })
  avatar?: ImagesEntity;

  @Column({ type: "varchar", length: 7 })
  color: string;

  @Column({ type: "varchar", length: 50, nullable: true })
  status?: string;

  @Column({ type: "integer", default: 0 })
  scores: number;

  @Column({ type: "integer", default: 0 })
  wins: number;

  @Column({ type: "integer", default: 0 })
  lose: number;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;

  @OneToMany(() => CustomersEntity, (customers) => customers.user, {
    cascade: true,
    orphanedRowAction: "nullify",
    onDelete: "CASCADE",
  })
  customers: number;

  @OneToMany(() => FriendEntity, (friend) => friend.friend, {
    cascade: true,
    orphanedRowAction: "nullify",
    onDelete: "CASCADE",
  })
  friend: number;

  @OneToMany(() => FriendEntity, (friend) => friend.user, {
    cascade: true,
    orphanedRowAction: "nullify",
    onDelete: "CASCADE",
  })
  user: number;

  @OneToMany(() => RoomEntity, (room) => room.creator, {
    cascade: true,
    orphanedRowAction: "nullify",
    onDelete: "CASCADE",
  })
  rooms: number;
}
