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

  /** null for accounts that only sign in with Google */
  @Column({ type: "varchar", length: 255, nullable: true })
  password: string | null;

  /** lower-cased; unique (index on lower(email) lives in the migration) */
  @Column({ type: "varchar", length: 255, nullable: true })
  email?: string | null;

  @Column({ type: "timestamp", nullable: true })
  emailVerifiedAt?: Date | null;

  /** when the current (still unconfirmed) mailbox was attached; drives the 7-day clean-up */
  @Column({ type: "timestamp", nullable: true })
  emailSetAt?: Date | null;

  @Column({ type: "date", nullable: true })
  birthDate?: Date | null;

  @Column({ type: "varchar", length: 64, nullable: true, unique: true })
  googleSub?: string | null;

  /** consent to "News" mailings */
  @Column({ type: "boolean", default: false })
  newsOptIn: boolean;

  @Column({ type: "varchar", length: 12, default: "ok" })
  emailStatus: "ok" | "bounced" | "complained";

  /** sha256 of the secret a guest keeps in localStorage; null for real accounts. */
  @Column({ type: "varchar", length: 64, nullable: true, unique: true, select: false })
  guestKeyHash?: string;

  /** AES-GCM encrypted TOTP secret of an admin (see utils/auth/totp.ts); null until 2FA is set up. */
  @Column({ type: "text", nullable: true, select: false })
  totpSecret?: string | null;

  @Column({ type: "boolean", default: false })
  totpEnabled?: boolean;

  /** IANA time zone of the player (missions reset at its midnight); set from the client. */
  @Column({ type: "varchar", length: 40, default: "UTC" })
  timezone?: string;

  /** When the player ticked "I am 18+"; null until then (required before the first purchase). */
  @Column({ type: "timestamp", nullable: true })
  adultConfirmedAt?: Date | null;

  /** legacy "secret recovery date"; replaced by birthDate, dropped from the code in A4 */
  @Column({ type: "date", nullable: true })
  dateRecover?: Date | null;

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
