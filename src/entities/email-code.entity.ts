import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

/** A 6-digit code from a letter (verify the mail / reset the password); only its hash is stored. */
@Entity()
export class EmailCodeEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 10 })
  purpose: "verify" | "reset";

  @Column({ type: "varchar", length: 64 })
  codeHash: string;

  @Column({ type: "timestamp" })
  expiresAt: Date;

  @Column({ type: "integer", default: 0 })
  attempts: number;

  @Column({ type: "timestamp", nullable: true })
  consumedAt?: Date | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
