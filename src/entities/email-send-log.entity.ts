import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

/** One service letter sent; the rate limits (per address / nickname / IP) are counted from here. */
@Entity()
export class EmailSendLogEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "varchar", length: 255, nullable: true })
  address?: string | null;

  @Index()
  @Column({ type: "varchar", length: 30, nullable: true })
  nickname?: string | null;

  @Index()
  @Column({ type: "varchar", length: 64, nullable: true })
  ip?: string | null;

  @Column({ type: "varchar", length: 20 })
  kind: string;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
