import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from "typeorm";

/** A school on the "School" plan: made by the owner in the admin panel after an invoice is paid. */
@Entity()
export class SchoolEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 120 })
  name: string;

  /** teacher seats (the admin of the school takes one) */
  @Column({ type: "integer", default: 20 })
  seats: number;

  @Column({ type: "timestamp", nullable: true })
  paidUntil?: Date | null;

  /** the invitation link for teachers carries this code */
  @Column({ type: "varchar", length: 24, unique: true })
  inviteCode: string;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}

/** A teacher belongs to one school at most. */
@Entity()
@Unique("UQ_school_member_user", ["userId"])
export class SchoolMemberEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: "integer" })
  schoolId: number;

  @Column({ type: "integer" })
  userId: number;

  @Column({ type: "varchar", length: 10, default: "teacher" })
  role: "admin" | "teacher";

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  joinedAt: Date;
}

/** An application for the School plan, from the public form; the owner reads them in the admin panel. */
@Entity()
export class SchoolLeadEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "varchar", length: 120 })
  institution: string;

  @Column({ type: "varchar", length: 80 })
  city: string;

  @Column({ type: "integer" })
  teachers: number;

  @Column({ type: "varchar", length: 80 })
  contactName: string;

  @Column({ type: "varchar", length: 80 })
  position: string;

  @Column({ type: "varchar", length: 120 })
  email: string;

  @Column({ type: "varchar", length: 1000, default: "" })
  comment: string;

  /** consent to process the data, given on the form */
  @Column({ type: "boolean", default: false })
  consent: boolean;

  @Column({ type: "boolean", default: false })
  handled: boolean;

  /** the Inbox conversation created for this application */
  @Column({ type: "integer", nullable: true })
  threadId?: number | null;

  @CreateDateColumn({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
  createdAt: Date;
}
