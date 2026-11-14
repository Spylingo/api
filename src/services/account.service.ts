import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { IsNull, Not, Repository } from "typeorm";
import { compare, hash } from "bcrypt";
import { createHash, randomBytes } from "crypto";

import { TypeUserEntity, UserEntity } from "@entities";
import { RegisterAccountDto, ResetCompleteDto, ResetRequestDto, ResetVerifyDto, VerifyDto } from "@dto/auth";
import {
  isValidEmail,
  isValidNickname,
  isValidPassword,
  nicknameSuggestions,
  normalizeEmail,
  unverifiedAction,
} from "./account.rules";
import { AuthSessionService } from "./auth-session.service";
import { EmailCodeService, SendTarget } from "./email-code.service";
import { MailService } from "./mail/mail.service";
import { RedisService } from "./redis.service";
import { TurnstileService } from "./turnstile.service";
import { GoogleAuthService, GoogleProfile } from "./google-auth.service";

export interface AccountCtx {
  ip?: string;
  lang?: string;
  turnstileToken?: string;
}

type Res<T> = { statusCode: number; data: T };
// compared against when the login is unknown, to keep sign-in timing flat
const DUMMY_PASSWORD_HASH = "$2b$10$KXVXAtbO.RNswcgzlbrUJe0KwmoJH.66TcIzL3qYBQV74tpZQWnLa";
const MIGRATE_TTL_S = 15 * 60;
const migrateKey = (ticket: string) => `migrate-ticket:${createHash("sha256").update(ticket).digest("hex")}`;
const GOOGLE_TTL_S = 15 * 60;
const GOOGLE_MAX_TRIES = 5;
const googleKey = (ticket: string) => `google-ticket:${createHash("sha256").update(String(ticket ?? "")).digest("hex")}`;
const TICKET_TTL_S = 10 * 60;
const ticketKey = (ticket: string) => `reset-ticket:${createHash("sha256").update(ticket).digest("hex")}`;
const ok = <T>(data: T, statusCode = HttpStatus.OK): Res<T> => ({ statusCode, data });
const fail = (status: HttpStatus, message: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ statusCode: status, code: message, message, ...extra }, status);

/** Sign-up with a confirmed mailbox, mail verification, password reset and the move of old accounts to an email. */
@Injectable()
export class AccountService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Account");
  private purgeTimer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(TypeUserEntity) private readonly types: Repository<TypeUserEntity>,
    private readonly codes: EmailCodeService,
    private readonly mail: MailService,
    private readonly redis: RedisService,
    private readonly sessions: AuthSessionService,
    private readonly turnstile: TurnstileService,
    private readonly google: GoogleAuthService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === "test") return;
    const run = () =>
      this.purgeUnverified()
        .then((r) => (r.deleted || r.cleared) && this.logger.log(`unverified clean-up: ${JSON.stringify(r)}`))
        .catch((e) => this.logger.error("unverified clean-up failed", e as Error));
    setTimeout(run, 60_000).unref();
    this.purgeTimer = setInterval(run, 6 * 3600_000);
    this.purgeTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.purgeTimer) clearInterval(this.purgeTimer);
  }

  async register(dto: RegisterAccountDto, ctx: AccountCtx = {}): Promise<Res<{ next: "verify"; email: string; ticket: string }>> {
    const email = normalizeEmail(dto.email);
    const nickname = String(dto.nickname ?? "").trim();
    if (!isValidEmail(email)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_EMAIL");
    if (!isValidNickname(nickname)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_NICKNAME");
    if (!isValidPassword(dto.password)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_PASSWORD");
    if (dto.consent !== true) throw fail(HttpStatus.BAD_REQUEST, "CONSENT_REQUIRED");

    if (await this.users.findOne({ where: { email } })) throw fail(HttpStatus.CONFLICT, "EMAIL_TAKEN");
    if (await this.byNickname(nickname)) {
      throw fail(HttpStatus.CONFLICT, "NICKNAME_TAKEN", { suggestions: await this.freeSuggestions(nickname) });
    }

    const target: SendTarget = { address: email, nickname, ip: ctx.ip };
    await this.assertCanSend(target, "verify", ctx);

    const type = await this.types.findOne({ where: { type: "user" } });
    if (!type) throw fail(HttpStatus.NOT_FOUND, "TYPE_NOT_FOUND");

    const user = new UserEntity();
    user.type = type;
    user.username = nickname;
    user.email = email;
    user.emailStatus = "ok"; // a bounce belongs to the old address
    user.emailVerifiedAt = null;
    user.emailSetAt = new Date();
    user.birthDate = new Date(dto.birthDate);
    user.color = dto.color;
    user.password = await hash(dto.password, 10);
    user.adultConfirmedAt = null;
    await this.users.save(user);

    await this.sendVerify(user, target, ctx);
    return ok({ next: "verify" as const, email, ticket: await this.issueMigrateTicket(user.id) }, HttpStatus.CREATED);
  }

  /** A short-lived key that lets the owner of a not yet confirmed account correct the address (`migrate`). */
  private async issueMigrateTicket(userId: number): Promise<string> {
    const ticket = randomBytes(32).toString("hex");
    await this.redis.set(migrateKey(ticket), userId, MIGRATE_TTL_S);
    return ticket;
  }

  /** Confirms the mailbox with the code from the letter; the caller then opens the session. */
  async verify(dto: VerifyDto, ctx: AccountCtx = {}): Promise<Res<{ user: UserEntity }>> {
    void ctx;
    const user = await this.users.findOne({ where: { email: normalizeEmail(dto.email) } });
    if (!user) throw fail(HttpStatus.BAD_REQUEST, "INVALID_CODE");
    if (!user.emailVerifiedAt) {
      this.throwForCode(await this.codes.check(user.id, "verify", dto.code));
      user.emailVerifiedAt = new Date();
      await this.users.save(user);
      await this.mail.send("welcome", user.email!, { nickname: user.username, lang: ctx.lang });
    } else {
      // the mailbox is already confirmed: a code cannot be used to open a session
      throw fail(HttpStatus.BAD_REQUEST, "INVALID_CODE");
    }
    delete user.password;
    return ok({ user });
  }

  /** A new verify code; the answer is the same for an unknown or already confirmed address. */
  async resendVerify(email: string, ctx: AccountCtx = {}): Promise<Res<{ sent: true }>> {
    const address = normalizeEmail(email);
    const user = await this.users.findOne({ where: { email: address } });
    const target: SendTarget = { address, nickname: user?.username, ip: ctx.ip };
    await this.assertCanSend(target, "verify", ctx);
    if (user && !user.emailVerifiedAt) await this.sendVerify(user, target, ctx);
    else await this.codes.logSend(target, "verify");
    return ok({ sent: true as const });
  }

  /** Always the same answer, whether the account exists or not. */
  async resetRequest(dto: ResetRequestDto, ctx: AccountCtx = {}): Promise<Res<{ sent: true }>> {
    const email = dto.email ? normalizeEmail(dto.email) : undefined;
    const nick = dto.nickname ? String(dto.nickname).trim() : undefined;
    if (!email && !nick) throw fail(HttpStatus.BAD_REQUEST, "EMAIL_OR_NICKNAME_REQUIRED");

    const user = await this.findForReset(email, nick);
    const target: SendTarget = { address: email ?? user?.email ?? null, nickname: nick ?? null, ip: ctx.ip };
    await this.assertCanSend(target, "reset", ctx);
    await this.codes.logSend(target, "reset");

    if (user?.email && user.emailVerifiedAt) {
      if (user.password === null) {
        await this.mail.send("googleOnly", user.email, { nickname: user.username, lang: ctx.lang });
      } else {
        const code = await this.codes.issue(user.id, "reset");
        await this.mail.send("reset", user.email, { nickname: user.username, code, lang: ctx.lang });
      }
    }
    return ok({ sent: true as const });
  }

  /** Checks the reset code and hands out a short-lived ticket for `resetComplete`. */
  async resetVerify(dto: ResetVerifyDto): Promise<Res<{ ticket: string }>> {
    const email = dto.email ? normalizeEmail(dto.email) : undefined;
    const nick = dto.nickname ? String(dto.nickname).trim() : undefined;
    const user = await this.findForReset(email, nick);
    if (!user || !user.emailVerifiedAt) throw fail(HttpStatus.BAD_REQUEST, "INVALID_CODE");
    this.throwForCode(await this.codes.check(user.id, "reset", dto.code));
    const ticket = randomBytes(32).toString("hex");
    await this.redis.set(ticketKey(ticket), user.id, TICKET_TTL_S);
    return ok({ ticket });
  }

  async resetComplete(dto: ResetCompleteDto, currentSessionId?: string, ctx: AccountCtx = {}): Promise<Res<{ done: true }>> {
    if (!isValidPassword(dto.password)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_PASSWORD");
    const userId = await this.redis.get<number>(ticketKey(dto.ticket ?? ""));
    const user = userId ? await this.users.findOne({ where: { id: userId } }) : null;
    if (!user) throw fail(HttpStatus.BAD_REQUEST, "INVALID_TICKET");

    await this.redis.delete(ticketKey(dto.ticket));
    user.password = await hash(dto.password, 10);
    await this.users.save(user);
    if (dto.logoutOthers !== false) await this.sessions.destroyOthers(user.id, currentSessionId);
    if (user.email) await this.mail.send("changed", user.email, { nickname: user.username, lang: ctx.lang });
    return ok({ done: true as const });
  }

  /** An old account (no mailbox yet, or one not confirmed) adds an email and gets a code. */
  async migrate(
    userId: number,
    dto: { email: string; birthDate?: string },
    ctx: AccountCtx = {},
  ): Promise<Res<{ next: "verify"; email: string }>> {
    const email = normalizeEmail(dto.email);
    if (!isValidEmail(email)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_EMAIL");
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw fail(HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
    if (user.emailVerifiedAt) throw fail(HttpStatus.CONFLICT, "ALREADY_VERIFIED");
    const other = await this.users.findOne({ where: { email } });
    if (other && other.id !== user.id) throw fail(HttpStatus.CONFLICT, "EMAIL_TAKEN");

    const target: SendTarget = { address: email, nickname: user.username, ip: ctx.ip };
    await this.assertCanSend(target, "verify", ctx);

    user.email = email;
    user.emailStatus = "ok"; // a bounce belongs to the old address
    user.emailVerifiedAt = null;
    user.emailSetAt = new Date();
    user.birthDate = dto.birthDate ? new Date(dto.birthDate) : (user.birthDate ?? user.dateRecover ?? null);
    await this.users.save(user);
    await this.sendVerify(user, target, ctx);
    return ok({ next: "verify" as const, email });
  }

  /** Sign in with an email or a nickname; only a confirmed mailbox opens the game session (the caller does that for `ok: true`). */
  async signIn(
    dto: { login: string; password: string },
    ctx: AccountCtx = {},
  ): Promise<
    Res<
      | { ok: true; user: UserEntity }
      | { ok: false; next: "verify"; email: string; ticket: string }
      | { ok: false; next: "migrate"; ticket: string }
    >
  > {
    void ctx;
    const login = String(dto.login ?? "").trim();
    const user = login.includes("@")
      ? await this.users.findOne({ where: { email: normalizeEmail(login) } })
      : await this.byNickname(login);
    // unknown login and wrong password must look identical and cost the same time
    const usable = user && user.type?.type !== "guest" && user.password ? user.password : null;
    const good = await compare(String(dto.password ?? ""), usable ?? DUMMY_PASSWORD_HASH);
    if (!user || !usable || !good) throw fail(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");

    if (!user.email) {
      const ticket = randomBytes(32).toString("hex");
      await this.redis.set(migrateKey(ticket), user.id, MIGRATE_TTL_S);
      return ok({ ok: false as const, next: "migrate" as const, ticket });
    }
    if (!user.emailVerifiedAt) {
      return ok({ ok: false as const, next: "verify" as const, email: user.email, ticket: await this.issueMigrateTicket(user.id) });
    }
    const { password: _password, ...safe } = user;
    return ok({ ok: true as const, user: safe as UserEntity });
  }

  /** `migrate` for an old account that just proved its password at sign-in (no session exists yet). */
  async migrateByTicket(
    ticket: string,
    dto: { email: string; birthDate?: string },
    ctx: AccountCtx = {},
  ): Promise<Res<{ next: "verify"; email: string; ticket: string }>> {
    const userId = await this.redis.get<number>(migrateKey(String(ticket ?? "")));
    if (!userId) throw fail(HttpStatus.BAD_REQUEST, "INVALID_TICKET");
    const res = await this.migrate(userId, dto, ctx);
    // the same ticket stays valid: a second typo can be fixed again
    return ok({ ...res.data, ticket });
  }

  /** A guest becomes a regular account in place (history stays) and must confirm the mailbox. */
  async upgradeGuest(
    userId: number,
    dto: RegisterAccountDto,
    ctx: AccountCtx = {},
  ): Promise<Res<{ next: "verify"; email: string; ticket: string }>> {
    const email = normalizeEmail(dto.email);
    const nickname = String(dto.nickname ?? "").trim();
    if (!isValidEmail(email)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_EMAIL");
    if (!isValidNickname(nickname)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_NICKNAME");
    if (!isValidPassword(dto.password)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_PASSWORD");
    if (dto.consent !== true) throw fail(HttpStatus.BAD_REQUEST, "CONSENT_REQUIRED");

    const guest = await this.users.findOne({ where: { id: userId } });
    if (!guest || guest.type?.type !== "guest") throw fail(HttpStatus.FORBIDDEN, "NOT_A_GUEST");
    if (await this.users.findOne({ where: { email } })) throw fail(HttpStatus.CONFLICT, "EMAIL_TAKEN");
    const taken = await this.byNickname(nickname);
    if (taken && taken.id !== guest.id) {
      throw fail(HttpStatus.CONFLICT, "NICKNAME_TAKEN", { suggestions: await this.freeSuggestions(nickname) });
    }
    const target: SendTarget = { address: email, nickname, ip: ctx.ip };
    await this.assertCanSend(target, "verify", ctx);

    const type = await this.types.findOne({ where: { type: "user" } });
    if (!type) throw fail(HttpStatus.NOT_FOUND, "TYPE_NOT_FOUND");
    guest.type = type;
    guest.username = nickname;
    guest.email = email;
    guest.emailStatus = "ok";
    guest.emailVerifiedAt = null;
    guest.emailSetAt = new Date();
    guest.birthDate = new Date(dto.birthDate);
    guest.color = dto.color;
    guest.password = await hash(dto.password, 10);
    guest.guestKeyHash = null;
    await this.users.save(guest);
    await this.sendVerify(guest, target, ctx);
    return ok({ next: "verify" as const, email, ticket: await this.issueMigrateTicket(guest.id) });
  }

  /** Clean-up of mailboxes that stayed unconfirmed for 7 days (see `unverifiedAction`). */
  async purgeUnverified(now = new Date()): Promise<{ deleted: number; cleared: number }> {
    const rows = await this.users.find({ where: { emailVerifiedAt: IsNull(), email: Not(IsNull()) } });
    let deleted = 0;
    let cleared = 0;
    for (const u of rows) {
      const action = unverifiedAction({ ...u, type: u.type?.type }, now);
      if (action === "delete") {
        await this.users.delete(u.id);
        deleted++;
      } else if (action === "clear") {
        await this.users.update(u.id, { email: null, emailSetAt: null });
        cleared++;
      }
    }
    return { deleted, cleared };
  }

  /**
   * Sign in with Google (an ID token from Sign in with Google). A known Google id signs in; a known email asks
   * for the account password (`googleLink`); a new email asks for nickname and birth date (`googleFill`).
   */
  async googleStart(
    idToken: string,
    ctx: AccountCtx = {},
  ): Promise<
    Res<
      | { ok: true; user: UserEntity }
      | { ok: false; next: "googleFill"; email: string; suggestion: string; ticket: string }
      | { ok: false; next: "googleLink"; email: string; ticket: string }
    >
  > {
    void ctx;
    let profile: GoogleProfile;
    try {
      profile = await this.google.verifyIdToken(idToken);
    } catch (e) {
      this.logger.warn(`Google token rejected: ${(e as Error).message}`);
      throw fail(HttpStatus.UNAUTHORIZED, "GOOGLE_TOKEN_INVALID");
    }

    const known = await this.users.findOne({ where: { googleSub: profile.sub } });
    if (known) {
      if (!known.emailVerifiedAt) {
        known.emailVerifiedAt = new Date();
        await this.users.save(known);
      }
      const { password: _p, ...safe } = known;
      return ok({ ok: true as const, user: safe as UserEntity });
    }

    const ticket = randomBytes(32).toString("hex");
    await this.redis.set(googleKey(ticket), { profile, tries: 0 }, GOOGLE_TTL_S);
    const existing = await this.users.findOne({ where: { email: profile.email } });
    if (existing) return ok({ ok: false as const, next: "googleLink" as const, email: profile.email, ticket });
    return ok({
      ok: false as const,
      next: "googleFill" as const,
      email: profile.email,
      suggestion: this.suggestNickname(profile),
      ticket,
    });
  }

  /** A new Google account: the mailbox is already confirmed by Google, so it can play at once. */
  async googleComplete(
    dto: { ticket: string; nickname: string; birthDate: string; color: string; consent: boolean; newsOptIn?: boolean },
    ctx: AccountCtx = {},
  ): Promise<Res<{ user: UserEntity }>> {
    const state = await this.redis.get<{ profile: GoogleProfile }>(googleKey(dto.ticket));
    if (!state) throw fail(HttpStatus.BAD_REQUEST, "INVALID_TICKET");
    const nickname = String(dto.nickname ?? "").trim();
    if (!isValidNickname(nickname)) throw fail(HttpStatus.BAD_REQUEST, "INVALID_NICKNAME");
    if (dto.consent !== true) throw fail(HttpStatus.BAD_REQUEST, "CONSENT_REQUIRED");
    if (!dto.birthDate || Number.isNaN(new Date(dto.birthDate).getTime())) throw fail(HttpStatus.BAD_REQUEST, "INVALID_BIRTH_DATE");
    if (await this.users.findOne({ where: { email: state.profile.email } })) throw fail(HttpStatus.CONFLICT, "EMAIL_TAKEN");
    if (await this.users.findOne({ where: { googleSub: state.profile.sub } })) throw fail(HttpStatus.CONFLICT, "GOOGLE_TAKEN");
    if (await this.byNickname(nickname)) {
      throw fail(HttpStatus.CONFLICT, "NICKNAME_TAKEN", { suggestions: await this.freeSuggestions(nickname) });
    }
    const type = await this.types.findOne({ where: { type: "user" } });
    if (!type) throw fail(HttpStatus.NOT_FOUND, "TYPE_NOT_FOUND");

    const user = new UserEntity();
    user.type = type;
    user.username = nickname;
    user.email = state.profile.email;
    user.emailVerifiedAt = new Date();
    user.googleSub = state.profile.sub;
    user.password = null;
    user.birthDate = new Date(dto.birthDate);
    user.color = dto.color;
    user.newsOptIn = dto.newsOptIn === true;
    await this.users.save(user);
    await this.redis.delete(googleKey(dto.ticket));
    await this.mail.send("welcome", user.email, { nickname, lang: ctx.lang });
    return ok({ user });
  }

  /** Adds Google to an account that has this email: only the account password proves it is theirs. */
  async googleLink(dto: { ticket: string; password: string }, ctx: AccountCtx = {}): Promise<Res<{ user: UserEntity }>> {
    const key = googleKey(dto.ticket);
    const state = await this.redis.get<{ profile: GoogleProfile; tries: number }>(key);
    if (!state) throw fail(HttpStatus.BAD_REQUEST, "INVALID_TICKET");
    const user = await this.users.findOne({ where: { email: state.profile.email } });
    if (!user) throw fail(HttpStatus.BAD_REQUEST, "INVALID_TICKET");

    const good = await compare(String(dto.password ?? ""), user.password ?? DUMMY_PASSWORD_HASH);
    if (!good || !user.password) {
      if (state.tries + 1 >= GOOGLE_MAX_TRIES) await this.redis.delete(key);
      else await this.redis.set(key, { ...state, tries: state.tries + 1 }, GOOGLE_TTL_S);
      throw fail(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
    }
    if (user.googleSub && user.googleSub !== state.profile.sub) throw fail(HttpStatus.CONFLICT, "GOOGLE_TAKEN");

    user.googleSub = state.profile.sub;
    // Google has just proved this mailbox
    if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
    await this.users.save(user);
    await this.redis.delete(key);
    await this.mail.send("linked", user.email!, { nickname: user.username, googleEmail: state.profile.email, lang: ctx.lang });
    const { password: _p, ...safe } = user;
    return ok({ user: safe as UserEntity });
  }

  private suggestNickname(profile: GoogleProfile): string {
    const raw = (profile.name ?? profile.email.split("@")[0]).replace(/[^A-Za-z0-9_.]/g, "");
    const base = raw.slice(0, 20);
    return isValidNickname(base) ? base : `agent${Math.floor(100 + Math.random() * 900)}`;
  }

  // ---- helpers ----

  private byNickname(nickname: string): Promise<UserEntity | null> {
    return this.users
      .createQueryBuilder("U")
      .where("lower(U.username) = lower(:nickname)", { nickname })
      .getOne();
  }

  private async freeSuggestions(nickname: string): Promise<string[]> {
    const out: string[] = [];
    for (let i = 0; i < 10 && out.length < 3; i++) {
      for (const s of nicknameSuggestions(nickname)) {
        if (out.length < 3 && !out.includes(s) && !(await this.byNickname(s))) out.push(s);
      }
    }
    return out;
  }

  private async findForReset(email?: string, nickname?: string): Promise<UserEntity | null> {
    if (email) return this.users.findOne({ where: { email } });
    return nickname ? this.byNickname(nickname) : null;
  }

  private async assertCanSend(target: SendTarget, kind: string, ctx: AccountCtx): Promise<void> {
    const captchaOk = ctx.turnstileToken ? await this.turnstile.verify(ctx.turnstileToken, ctx.ip) : false;
    await this.codes.assertCanSend(target, kind, captchaOk);
  }

  private async sendVerify(user: UserEntity, target: SendTarget, ctx: AccountCtx): Promise<void> {
    const code = await this.codes.issue(user.id, "verify");
    await this.mail.send("verify", user.email!, { nickname: user.username, code, lang: ctx.lang });
    await this.codes.logSend(target, "verify");
  }

  private throwForCode(result: "ok" | "invalid" | "expired" | "locked"): void {
    if (result === "ok") return;
    if (result === "locked") throw fail(HttpStatus.TOO_MANY_REQUESTS, "CODE_LOCKED");
    if (result === "expired") throw fail(HttpStatus.GONE, "CODE_EXPIRED");
    throw fail(HttpStatus.BAD_REQUEST, "INVALID_CODE");
  }
}
