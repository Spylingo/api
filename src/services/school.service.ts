import { HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomBytes } from "crypto";
import { In, MoreThan, Repository } from "typeorm";

import {
  AcademyClassEntity,
  AcademyGameEntity,
  AcademyStudentEntity,
  AcademyWordListEntity,
  MailMessageEntity,
  MailThreadEntity,
  SchoolEntity,
  SchoolLeadEntity,
  SchoolMemberEntity,
  UserEntity,
} from "@entities";

const fail = (status: HttpStatus, code: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ message: code, code, ...extra }, status);
const newCode = () => randomBytes(9).toString("base64url");

export const SCHOOL_DEFAULT_SEATS = 20;
const LEADS_PER_EMAIL_HOUR = 3;

export interface LeadInput {
  institution: string;
  city: string;
  teachers: number;
  contactName: string;
  position: string;
  email: string;
  comment?: string;
  consent: boolean;
}

/**
 * The School plan: an invoice-paid school with up to 20 teacher seats. The school admin invites teachers,
 * sees classes and reports WITHOUT student names, and manages the department's shared word lists.
 */
@Injectable()
export class SchoolService {
  private readonly logger = new Logger(SchoolService.name);

  constructor(
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(SchoolMemberEntity) private readonly members: Repository<SchoolMemberEntity>,
    @InjectRepository(SchoolLeadEntity) private readonly leads: Repository<SchoolLeadEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(AcademyClassEntity) private readonly classes: Repository<AcademyClassEntity>,
    @InjectRepository(AcademyStudentEntity) private readonly students: Repository<AcademyStudentEntity>,
    @InjectRepository(AcademyGameEntity) private readonly games: Repository<AcademyGameEntity>,
    @InjectRepository(AcademyWordListEntity) private readonly lists: Repository<AcademyWordListEntity>,
    @InjectRepository(MailThreadEntity) private readonly threads: Repository<MailThreadEntity>,
    @InjectRepository(MailMessageEntity) private readonly messages: Repository<MailMessageEntity>,
  ) {}

  // ---- the application form (public)

  async submitLead(input: LeadInput) {
    if (!input.consent) throw fail(HttpStatus.BAD_REQUEST, "CONSENT_REQUIRED");
    const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
    const email = clean(input.email, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(HttpStatus.BAD_REQUEST, "BAD_EMAIL");
    const recent = await this.leads.count({ where: { email, createdAt: MoreThan(new Date(Date.now() - 3600_000)) } });
    if (recent >= LEADS_PER_EMAIL_HOUR) throw fail(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_LEADS");
    const row = {
      institution: clean(input.institution, 120),
      city: clean(input.city, 80),
      teachers: Math.max(1, Math.min(10000, Math.floor(Number(input.teachers) || 1))),
      contactName: clean(input.contactName, 80),
      position: clean(input.position, 80),
      email,
      comment: clean(input.comment, 1000),
      consent: true,
    };
    if (!row.institution || !row.city || !row.contactName || !row.position) throw fail(HttpStatus.BAD_REQUEST, "FIELDS_REQUIRED");
    const lead = await this.leads.save(row);
    // the application also lands in the admin Inbox (label SCHOOL); the form itself must not fail because of it
    try {
      const threadId = await this.openInboxThread(row);
      await this.leads.update(lead.id, { threadId });
    } catch (e) {
      this.logger.error(`application ${lead.id} saved, but its Inbox thread was not created: ${(e as Error).message}`);
    }
    return { ok: true };
  }

  /** One conversation per application: the form fields as the first incoming letter. */
  private async openInboxThread(row: {
    institution: string;
    city: string;
    teachers: number;
    contactName: string;
    position: string;
    email: string;
    comment: string;
  }): Promise<number> {
    const subject = `Заявка школи: ${row.institution}`.slice(0, 300);
    const user = await this.users.findOne({ where: { email: row.email } });
    const thread = await this.threads.save(
      this.threads.create({
        subject,
        peerEmail: row.email,
        peerUserId: user?.id ?? null,
        label: "school",
        status: "new",
        lastAt: new Date(),
      }),
    );
    const text = [
      `Заклад: ${row.institution}`,
      `Місто: ${row.city}`,
      `Вчителів: ${row.teachers}`,
      `Контакт: ${row.contactName}, ${row.position}`,
      `Email: ${row.email}`,
      row.comment ? `\nКоментар:\n${row.comment}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    await this.messages.save(
      this.messages.create({
        threadId: thread.id,
        direction: "in",
        resendEmailId: null,
        messageId: null,
        from: row.email,
        to: process.env.MAIL_SCHOOL_ADDRESS ?? "school@spylingo.com",
        subject,
        html: null,
        text,
        deliveryStatus: null,
      }),
    );
    return thread.id;
  }

  // ---- admin panel (owner)

  adminLeads() {
    return this.leads.find({ order: { handled: "ASC", createdAt: "DESC" }, take: 500 });
  }

  async markLead(id: number, handled: boolean) {
    await this.leads.update(id, { handled });
    return { ok: true };
  }

  async adminSchools() {
    const schools = await this.schools.find({ order: { createdAt: "DESC" } });
    const members = schools.length ? await this.members.find({ where: { schoolId: In(schools.map((s) => s.id)) } }) : [];
    const names = await this.names(members.map((m) => m.userId));
    return schools.map((s) => ({
      ...s,
      used: members.filter((m) => m.schoolId === s.id).length,
      admins: members.filter((m) => m.schoolId === s.id && m.role === "admin").map((m) => names.get(m.userId) ?? ""),
    }));
  }

  /** After an invoice is paid: create the school and make the named account its first administrator. */
  async adminCreate(dto: { name: string; seats?: number; paidUntil?: string | null; adminUsername: string }) {
    const admin = await this.users.findOne({ where: { username: dto.adminUsername } });
    if (!admin) throw fail(HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
    if (await this.members.findOne({ where: { userId: admin.id } })) throw fail(HttpStatus.CONFLICT, "ALREADY_IN_SCHOOL");
    const school = await this.schools.save({
      name: dto.name.trim().slice(0, 120),
      seats: dto.seats && dto.seats > 0 ? Math.min(dto.seats, 1000) : SCHOOL_DEFAULT_SEATS,
      paidUntil: dto.paidUntil ? new Date(dto.paidUntil) : null,
      inviteCode: newCode(),
    });
    await this.members.save({ schoolId: school.id, userId: admin.id, role: "admin" });
    return { id: school.id };
  }

  async adminUpdate(id: number, dto: { name?: string; seats?: number; paidUntil?: string | null }) {
    const school = await this.schools.findOne({ where: { id } });
    if (!school) throw fail(HttpStatus.NOT_FOUND, "SCHOOL_NOT_FOUND");
    if (dto.name) school.name = dto.name.trim().slice(0, 120);
    if (dto.seats && dto.seats > 0) school.seats = Math.min(dto.seats, 1000);
    if (dto.paidUntil !== undefined) school.paidUntil = dto.paidUntil ? new Date(dto.paidUntil) : null;
    await this.schools.save(school);
    return { ok: true };
  }

  // ---- the school administrator and teachers

  private async names(ids: number[]): Promise<Map<number, string>> {
    if (!ids.length) return new Map();
    const rows = await this.users.find({ where: { id: In(ids) } });
    return new Map(rows.map((u) => [u.id, u.username]));
  }

  private async membership(userId: number) {
    const m = await this.members.findOne({ where: { userId } });
    if (!m) return null;
    const school = await this.schools.findOne({ where: { id: m.schoolId } });
    return school ? { m, school } : null;
  }

  private paid(s: SchoolEntity) {
    return !s.paidUntil || s.paidUntil > new Date();
  }

  /** My school: seats, teachers and (for the administrator) classes with totals but no student names. */
  async mine(userId: number) {
    const found = await this.membership(userId);
    if (!found) return null;
    const { m, school } = found;
    const people = await this.members.find({ where: { schoolId: school.id } });
    const names = await this.names(people.map((p) => p.userId));
    const base = {
      id: school.id,
      name: school.name,
      role: m.role,
      seats: school.seats,
      used: people.length,
      paid: this.paid(school),
      paidUntil: school.paidUntil ?? null,
    };
    if (m.role !== "admin") return base;

    const classes = people.length ? await this.classes.find({ where: { teacherId: In(people.map((p) => p.userId)) } }) : [];
    const ids = classes.map((c) => c.id);
    const counts = ids.length
      ? await this.students.createQueryBuilder("s").select("s.classId", "classId").addSelect("COUNT(*)", "n").where("s.classId IN (:...ids)", { ids }).groupBy("s.classId").getRawMany()
      : [];
    const played = ids.length
      ? await this.games
          .createQueryBuilder("g")
          .select("g.classId", "classId")
          .addSelect("COUNT(*)", "games")
          .addSelect("COALESCE(SUM(g.guessed),0)", "guessed")
          .addSelect("COALESCE(SUM(g.missed),0)", "missed")
          .where("g.classId IN (:...ids)", { ids })
          .groupBy("g.classId")
          .getRawMany()
      : [];
    const shared = await this.lists.find({ where: { schoolId: school.id } });
    return {
      ...base,
      inviteCode: school.inviteCode,
      teachers: people.map((p) => ({ userId: p.userId, username: names.get(p.userId) ?? "", role: p.role })),
      classes: classes.map((c) => {
        const g = played.find((r) => Number(r.classId) === c.id);
        const guessed = Number(g?.guessed ?? 0);
        const missed = Number(g?.missed ?? 0);
        return {
          id: c.id,
          name: c.name,
          teacher: names.get(c.teacherId) ?? "",
          students: Number(counts.find((r) => Number(r.classId) === c.id)?.n ?? 0),
          games: Number(g?.games ?? 0),
          accuracy: guessed + missed ? Math.round((guessed / (guessed + missed)) * 100) : null,
        };
      }),
      sharedLists: shared.length,
    };
  }

  async newInvite(userId: number) {
    const found = await this.membership(userId);
    if (!found) throw fail(HttpStatus.NOT_FOUND, "NO_SCHOOL");
    const { m, school } = found;
    if (m.role !== "admin") throw fail(HttpStatus.FORBIDDEN, "NOT_SCHOOL_ADMIN");
    school.inviteCode = newCode();
    await this.schools.save(school);
    return { inviteCode: school.inviteCode };
  }

  /** A teacher accepts the invitation link of the school (a seat is needed; the plan must be paid). */
  async join(userId: number, code: string) {
    const school = await this.schools.findOne({ where: { inviteCode: code } });
    if (!school) throw fail(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND");
    if (!this.paid(school)) throw fail(HttpStatus.PAYMENT_REQUIRED, "SCHOOL_NOT_PAID");
    const existing = await this.members.findOne({ where: { userId } });
    if (existing) {
      if (existing.schoolId === school.id) return { id: school.id };
      throw fail(HttpStatus.CONFLICT, "ALREADY_IN_SCHOOL");
    }
    if ((await this.members.count({ where: { schoolId: school.id } })) >= school.seats) throw fail(HttpStatus.CONFLICT, "NO_SEATS");
    await this.members.save({ schoolId: school.id, userId, role: "teacher" });
    return { id: school.id };
  }

  /** Leave (a teacher) or remove a teacher (the administrator). The last administrator cannot leave. */
  async removeMember(userId: number, target: number) {
    const found = await this.membership(userId);
    if (!found) throw fail(HttpStatus.NOT_FOUND, "NO_SCHOOL");
    if (target !== userId && found.m.role !== "admin") throw fail(HttpStatus.FORBIDDEN, "NOT_SCHOOL_ADMIN");
    const row = await this.members.findOne({ where: { userId: target, schoolId: found.school.id } });
    if (!row) throw fail(HttpStatus.NOT_FOUND, "NOT_A_MEMBER");
    if (row.role === "admin" && (await this.members.count({ where: { schoolId: found.school.id, role: "admin" } })) <= 1) {
      throw fail(HttpStatus.BAD_REQUEST, "LAST_ADMIN");
    }
    await this.members.delete({ id: row.id });
    // lists the teacher shared stay with the school only while they are members
    await this.lists.update({ teacherId: target, schoolId: found.school.id }, { schoolId: null });
    return { ok: true };
  }
}
