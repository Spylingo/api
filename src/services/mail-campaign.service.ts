import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";

import {
  AcademyTeacherEntity,
  MailCampaignEntity,
  SubscriptionEntity,
  UserEntity,
  UserXpEntity,
} from "@entities";
import { MailService } from "./mail/mail.service";
import { MailMessage } from "./mail/mail.provider";
import { renderReply } from "./mail/reply-template";
import { makeUnsubscribeToken, readUnsubscribeToken } from "./mail/unsubscribe-token";
import { rankFor } from "./progress.rules";

const fail = (status: HttpStatus, code: string) => new HttpException({ statusCode: status, message: code, code }, status);

export type Audience = {
  mode: "users" | "group" | "all";
  userIds?: number[];
  group?: "agency" | "teachers";
  /** only players with XP activity in the last N days */
  active?: number;
};

export const MODERATOR = 2;
export const ADMIN = 10;
export const CONFIRM_WORD = "ВСІМ";
const BATCH = 100;
const PARAMS_PER_QUERY = 5000;
const chunk = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Individual users: a moderator may; a group or everybody: administrators only, everybody also with the word typed. */
export function assertCanTarget(level: number, audience: Audience, confirm?: string): void {
  // an unknown mode must never fall through to "everybody"
  if (!["users", "group", "all"].includes(audience?.mode)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_AUDIENCE");
  if (audience.mode === "users") {
    if (level < MODERATOR) throw new ForbiddenException("You do not have permission to do this");
    return;
  }
  if (level < ADMIN) throw new ForbiddenException("Mailings to a group or to everybody are for administrators");
  if (audience.mode === "all" && confirm !== CONFIRM_WORD) throw fail(HttpStatus.BAD_REQUEST, "CONFIRM_REQUIRED");
}

/** The last word on who may get a letter, whatever the query said. */
export const isEligible = (u: Pick<UserEntity, "emailVerifiedAt" | "emailStatus" | "newsOptIn" | "email">, kind: "service" | "news"): boolean =>
  !!u.email && !!u.emailVerifiedAt && u.emailStatus === "ok" && (kind === "service" || u.newsOptIn === true);

/** `{nickname}` and `{rank}`; anything else in braces stays as written. */
export const fillVars = (template: string, vars: { nickname: string; rank: string }): string =>
  template.replace(/\{(nickname|rank)\}/g, (_, k: "nickname" | "rank") => vars[k]);

const apiUrl = () => (process.env.PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

/** Mass mail: who gets it, sending in batches, scheduling, unsubscribe, delivery counters. */
@Injectable()
export class MailCampaignService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MailCampaignService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(MailCampaignEntity) private readonly campaigns: Repository<MailCampaignEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subs: Repository<SubscriptionEntity>,
    @InjectRepository(AcademyTeacherEntity) private readonly teachers: Repository<AcademyTeacherEntity>,
    @InjectRepository(UserXpEntity) private readonly xp: Repository<UserXpEntity>,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.runDue().catch((e) => this.logger.error(e.message)), 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---- who

  async audience(filter: Audience, kind: "service" | "news", now = new Date()): Promise<UserEntity[]> {
    let ids: number[] | null = null;
    const narrow = (next: number[]) => (ids = ids ? ids.filter((i) => next.includes(i)) : next);

    if (filter.mode === "users") narrow(filter.userIds ?? []);
    if (filter.mode === "group") {
      if (filter.group === "agency") {
        const rows = await this.subs.find({ where: { status: In(["active", "trialing"]) } });
        narrow(rows.filter((r) => !r.currentPeriodEnd || r.currentPeriodEnd > now).map((r) => r.userId));
      } else if (filter.group === "teachers") {
        narrow((await this.teachers.find()).map((t) => t.userId));
      } else {
        throw fail(HttpStatus.BAD_REQUEST, "GROUP_REQUIRED");
      }
    }
    if (filter.mode !== "users" && filter.active && filter.active > 0) {
      const since = new Date(now.getTime() - filter.active * 86_400_000);
      const rows = await this.xp
        .createQueryBuilder("X")
        .select("DISTINCT X.userId", "userId")
        .where("X.createdAt >= :since", { since })
        .getRawMany<{ userId: number }>();
      narrow(rows.map((r) => Number(r.userId)));
    }
    if (ids && ids.length === 0) return [];

    const base = { emailStatus: "ok" as const, ...(kind === "news" ? { newsOptIn: true } : {}) };
    // a long id list goes in chunks: one query cannot take tens of thousands of parameters
    const rows: UserEntity[] = ids
      ? (await Promise.all(chunk(ids, PARAMS_PER_QUERY).map((part) => this.users.find({ where: { ...base, id: In(part) } })))).flat()
      : await this.users.find({ where: base });
    return rows.filter((u) => isEligible(u, kind));
  }

  async count(filter: Audience, kind: "service" | "news", level: number, confirm?: string): Promise<{ count: number }> {
    // counting everybody needs no confirmation word, only the level
    assertCanTarget(level, filter, filter.mode === "all" ? CONFIRM_WORD : confirm);
    return { count: (await this.audience(filter, kind)).length };
  }

  /** Picks for the "individuals" chips: by id, nickname or address, at most 10. Moderators need it, so it is not the user table. */
  async searchUsers(q: string): Promise<{ id: number; username: string; email: string; emailStatus: string }[]> {
    const needle = String(q ?? "").trim().toLowerCase();
    if (needle.length < 2) return [];
    const like = `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.users
      .createQueryBuilder("U")
      .select(["U.id", "U.username", "U.email", "U.emailStatus"])
      .where("U.email IS NOT NULL")
      .andWhere("(CAST(U.id AS text) = :needle OR lower(U.username) LIKE :like OR lower(U.email) LIKE :like)", { needle, like })
      .orderBy("U.id", "ASC")
      .limit(10)
      .getMany();
    return rows.map((u) => ({ id: u.id, username: u.username, email: u.email!, emailStatus: u.emailStatus }));
  }

  // ---- the campaign

  async create(
    dto: { subject: string; preheader?: string; body: string; kind: "service" | "news"; audience: Audience },
    authorId: number,
    level: number,
  ) {
    assertCanTarget(level, dto.audience, dto.audience.mode === "all" ? CONFIRM_WORD : undefined);
    if (!dto.subject?.trim() || !dto.body?.trim()) throw fail(HttpStatus.BAD_REQUEST, "SUBJECT_AND_BODY_REQUIRED");
    const row = await this.campaigns.save(
      this.campaigns.create({
        subject: dto.subject.trim().slice(0, 300),
        preheader: (dto.preheader ?? "").slice(0, 300),
        body: dto.body,
        kind: dto.kind,
        audience: dto.audience as Record<string, unknown>,
        status: "draft",
        authorId,
      }),
    );
    return { id: row.id };
  }

  list() {
    return this.campaigns.find({ order: { createdAt: "DESC" }, take: 100 });
  }

  private async load(id: number): Promise<MailCampaignEntity> {
    const c = await this.campaigns.findOne({ where: { id } });
    if (!c) throw fail(HttpStatus.NOT_FOUND, "CAMPAIGN_NOT_FOUND");
    return c;
  }

  /** The permission check runs again here: whoever sends must be allowed to address this audience. */
  private async guard(c: MailCampaignEntity, level: number, confirm?: string) {
    assertCanTarget(level, c.audience as unknown as Audience, confirm);
    if (c.status !== "draft" && c.status !== "scheduled") throw fail(HttpStatus.CONFLICT, "ALREADY_SENT");
  }

  /** One letter to the author, with sample values, so the look can be checked. Not counted anywhere. */
  async test(id: number, authorId: number): Promise<{ sentTo: string }> {
    const c = await this.load(id);
    const me = await this.users.findOne({ where: { id: authorId } });
    if (!me?.email) throw fail(HttpStatus.BAD_REQUEST, "NO_EMAIL_ON_ACCOUNT");
    const [msg] = this.compose(c, [{ user: me, rank: "—" }]);
    await this.mail.sendRaw({ ...msg, subject: `[TEST] ${msg.subject}`, tags: undefined });
    return { sentTo: me.email };
  }

  async schedule(id: number, at: Date, level: number, confirm?: string) {
    const c = await this.load(id);
    await this.guard(c, level, confirm);
    if (!(at.getTime() > Date.now())) throw fail(HttpStatus.BAD_REQUEST, "SCHEDULE_IN_PAST");
    await this.campaigns.update(id, { status: "scheduled", scheduledAt: at });
    return { status: "scheduled" as const };
  }

  /** Starts now; the work continues in the background and the answer does not wait for it. */
  async send(id: number, level: number, confirm?: string) {
    const c = await this.load(id);
    await this.guard(c, level, confirm);
    const claimed = await this.campaigns.update({ id, status: c.status }, { status: "sending", scheduledAt: null });
    if (!claimed.affected) throw fail(HttpStatus.CONFLICT, "ALREADY_SENT");
    void this.run(id).catch((e) => this.logger.error(`campaign ${id} failed: ${(e as Error).message}`));
    return { status: "sending" as const };
  }

  /** Scheduled campaigns whose time has come; each is claimed atomically so two instances never both send. */
  async runDue(now = new Date()): Promise<number> {
    const due = (await this.campaigns.find({ where: { status: "scheduled" } })).filter((c) => c.scheduledAt && c.scheduledAt <= now);
    let started = 0;
    for (const c of due) {
      const claimed = await this.campaigns.update({ id: c.id, status: "scheduled" }, { status: "sending" });
      if (!claimed.affected) continue;
      started++;
      await this.run(c.id).catch((e) => this.logger.error(`campaign ${c.id} failed: ${(e as Error).message}`));
    }
    return started;
  }

  /** Sends to everybody eligible now, 100 letters per request. */
  async run(id: number): Promise<{ total: number }> {
    const c = await this.load(id);
    const recipients = await this.audience(c.audience as unknown as Audience, c.kind);
    const xp = await this.xpOf(recipients.map((u) => u.id));
    const items = recipients.map((user) => ({ user, rank: rankFor(xp.get(user.id) ?? 0).id as string }));
    const delay = Number(process.env.MAIL_BATCH_DELAY_MS ?? 600);

    let sent = 0;
    for (let i = 0; i < items.length; i += BATCH) {
      const chunk = this.compose(c, items.slice(i, i + BATCH));
      try {
        await this.mail.sendBatch(chunk);
        sent += chunk.length;
      } catch (e) {
        // one failed batch must not stop the rest; the counter shows how many really went out
        this.logger.error(`campaign ${id}: batch at ${i} failed: ${(e as Error).message}`);
      }
      if (delay && i + BATCH < items.length) await new Promise((r) => setTimeout(r, delay));
    }
    await this.campaigns.update(id, { status: "sent", sentAt: new Date(), total: sent });
    return { total: sent };
  }

  private async xpOf(ids: number[]): Promise<Map<number, number>> {
    const map = new Map<number, number>();
    if (!ids.length) return map;
    for (const part of chunk(ids, PARAMS_PER_QUERY)) {
      const rows = await this.xp
        .createQueryBuilder("X")
        .select("X.userId", "userId")
        .addSelect("COALESCE(SUM(X.amount), 0)", "xp")
        .where("X.userId IN (:...ids)", { ids: part })
        .groupBy("X.userId")
        .getRawMany<{ userId: number; xp: string }>();
      for (const r of rows) map.set(Number(r.userId), Number(r.xp));
    }
    return map;
  }

  private compose(c: MailCampaignEntity, items: { user: UserEntity; rank: string }[]): MailMessage[] {
    const from = process.env.MAIL_FROM_NEWS || process.env.MAIL_FROM_NOREPLY || "Spylingo <noreply@spylingo.com>";
    return items.map(({ user, rank }) => {
      const vars = { nickname: user.username, rank };
      const news = c.kind === "news";
      const url = news ? `${apiUrl()}/unsubscribe?t=${makeUnsubscribeToken(user.id)}` : "";
      const body = renderReply(fillVars(c.body, vars), true, {
        preheader: c.preheader ? fillVars(c.preheader, vars) : undefined,
        footerHtml: news ? `<a href="${url}" style="color:#6B675E">Відписатися / Unsubscribe</a>` : undefined,
        footerText: news ? `Відписатися / Unsubscribe: ${url}` : undefined,
      });
      return {
        from,
        to: user.email!,
        subject: fillVars(c.subject, vars),
        html: body.html,
        text: body.text,
        headers: news ? { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined,
        tags: [{ name: "campaign", value: String(c.id) }],
      };
    });
  }

  // ---- delivery counters from the webhooks

  /** `email.delivered|opened|bounced` with our `campaign` tag add to the campaign's counters. */
  async recordEvent(event: { type: string; data?: Record<string, unknown> }): Promise<boolean> {
    const column = { "email.delivered": "delivered", "email.opened": "opened", "email.bounced": "bounced" }[event.type] as
      | "delivered"
      | "opened"
      | "bounced"
      | undefined;
    if (!column) return false;
    const tags = event.data?.tags as Record<string, string> | { name: string; value: string }[] | undefined;
    const raw = Array.isArray(tags) ? tags.find((t) => t.name === "campaign")?.value : tags?.campaign;
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) return false;
    await this.campaigns.increment({ id }, column, 1);
    return true;
  }

  // ---- unsubscribe

  /** A signed link (or the mail client's one-click POST) turns the "News" consent off. */
  async unsubscribe(token: string): Promise<{ ok: true }> {
    const id = readUnsubscribeToken(token);
    if (id === null) throw fail(HttpStatus.BAD_REQUEST, "INVALID_TOKEN");
    await this.users.update(id, { newsOptIn: false });
    return { ok: true };
  }
}
