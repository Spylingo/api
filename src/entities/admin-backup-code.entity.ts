import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

/** One-time 2FA recovery code of an admin; only a hash is stored. */
@Entity()
export class AdminBackupCodeEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 64 })
  codeHash: string;

  @Column({ type: "timestamp", nullable: true })
  usedAt?: Date | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
