import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

/** Sign-ins, sign-outs and every data change made from the admin panel. */
@Entity()
export class AdminAuditLogEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer", nullable: true })
  userId?: number | null;

  @Column({ type: "varchar", length: 40 })
  action: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  resource?: string | null;

  @Column({ type: "varchar", length: 64, nullable: true })
  ip?: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  userAgent?: string | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
