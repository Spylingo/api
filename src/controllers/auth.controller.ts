import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { AccountService, AuthService, AuthSessionService } from "@services";
import type { AccountCtx } from "services/account.service";
import { GameService } from "services/game.service";
import { GameError } from "services/game.types";
import {
  LoginDto,
  UpdateUserDto,
  FindSearchUserDto,
  GuestDto,
  RegisterAccountDto,
  VerifyDto,
  ResetRequestDto,
  ResetVerifyDto,
  ResetCompleteDto,
  SignInDto,
  MigrateDto,
  GoogleDto,
  GoogleCompleteDto,
  GoogleLinkDto,
} from "@dto/auth";
import { UserEntity } from "@entities";
import { Auth } from "@middleware";
import { AuthUser } from "@utils/decorators";
import { AuthPayload } from "@utils/auth";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authSession: AuthSessionService,
    private readonly gameService: GameService,
    private readonly account: AccountService,
  ) {}

  private accountCtx(req: Request, turnstileToken?: string): AccountCtx {
    const lang = String(req.headers["accept-language"] ?? "uk").slice(0, 2).toLowerCase();
    return { ip: req.ip, lang: lang === "en" ? "en" : "uk", turnstileToken };
  }

  /** Account with a mailbox that must be confirmed: the answer leads to the code screen. */
  @Post("register")
  register(@Body() dto: RegisterAccountDto, @Req() req: Request) {
    return this.account.register(dto, this.accountCtx(req, dto.turnstileToken));
  }

  /** The right code confirms the mailbox and opens the game session. */
  @Post("verify")
  @HttpCode(200)
  async verify(
    @Body() dto: VerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.verify(dto, this.accountCtx(req));
    await this.authSession.login(req, res, result.data.user);
    return result;
  }

  @Post("verify/resend")
  @HttpCode(200)
  resendVerify(@Body() body: { email: string; turnstileToken?: string }, @Req() req: Request) {
    return this.account.resendVerify(String(body?.email ?? ""), this.accountCtx(req, body?.turnstileToken));
  }

  @Post("reset/request")
  @HttpCode(200)
  resetRequest(@Body() dto: ResetRequestDto, @Req() req: Request) {
    return this.account.resetRequest(dto, this.accountCtx(req, dto.turnstileToken));
  }

  @Post("reset/verify")
  @HttpCode(200)
  resetVerify(@Body() dto: ResetVerifyDto) {
    return this.account.resetVerify(dto);
  }

  @Post("reset/complete")
  @HttpCode(200)
  resetComplete(@Body() dto: ResetCompleteDto, @Req() req: Request) {
    return this.account.resetComplete(dto, req.sessionID, this.accountCtx(req));
  }

  /** Sign in with Google: an ID token in, a session (`ok: true`) or the next step (`googleFill` / `googleLink`) out. */
  @Post("google")
  @HttpCode(200)
  async google(
    @Body() dto: GoogleDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.googleStart(dto.idToken, this.accountCtx(req));
    if (result.data.ok) await this.authSession.login(req, res, result.data.user);
    return result;
  }

  @Post("google/complete")
  @HttpCode(200)
  async googleComplete(
    @Body() dto: GoogleCompleteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.googleComplete(dto, this.accountCtx(req));
    await this.authSession.login(req, res, result.data.user);
    return result;
  }

  @Post("google/link")
  @HttpCode(200)
  async googleLink(
    @Body() dto: GoogleLinkDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.googleLink(dto, this.accountCtx(req));
    await this.authSession.login(req, res, result.data.user);
    return result;
  }

  /** An old account (it just signed in and got a ticket) adds its mailbox, then confirms it through /auth/verify. */
  @Post("migrate")
  @HttpCode(200)
  migrate(@Body() dto: MigrateDto, @Req() req: Request) {
    return this.account.migrateByTicket(
      dto.ticket,
      { email: dto.email, birthDate: dto.birthDate },
      this.accountCtx(req, dto.turnstileToken),
    );
  }

  private sessionUser(user: UserEntity) {
    return {
      id: user.id,
      username: user.username,
      color: user.color,
      avatar: user.avatar?.path ?? null,
      guest: false,
    };
  }

  @Post("guest")
  async guest(
    @Body() guestDto: GuestDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.guest(guestDto);
    await this.authSession.login(
      req,
      res,
      (result as { data: { user: UserEntity } }).data.user,
    );
    return result;
  }

  /** Public: registration form checks a nickname (case-insensitive) before submit. */
  @Get("nickname-available")
  nicknameAvailable(@Query("nickname") nickname: string) {
    return this.authService.nicknameAvailable(String(nickname ?? "").trim());
  }

  @Auth(0)
  @Get("username-free")
  usernameFree(
    @Query("username") username: string,
    @AuthUser() auth: AuthPayload,
  ) {
    return this.authService.usernameFree(auth.sub.id, String(username ?? "").trim());
  }

  /** Existing accounts tick "I am 18+" before their first purchase. */
  @Auth(1)
  @Post("adult")
  @HttpCode(200)
  confirmAdult(@AuthUser() auth: AuthPayload) {
    return this.authService.confirmAdult(auth.sub.id);
  }

  /** Guest -> account, keeping the same record (see `AuthService.upgradeGuest`). */
  @Auth(0)
  @Post("guest/upgrade")
  @HttpCode(200)
  async upgradeGuest(
    @Body() dto: RegisterAccountDto,
    @AuthUser() auth: AuthPayload,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.upgradeGuest(auth.sub.id, dto, this.accountCtx(req, dto.turnstileToken));
    // the row is now an account with an unconfirmed mailbox: no game session until /auth/verify
    await this.authSession.logout(req, res);
    return result;
  }

  /** Guest signs into an existing account and is merged into it. */
  @Auth(0)
  @Post("guest/merge")
  @HttpCode(200)
  async mergeGuest(
    @Body() dto: LoginDto,
    @AuthUser() auth: AuthPayload,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.mergeGuest(
      auth.sub.id,
      dto,
      async (guest, target) => {
        try {
          await this.gameService.transferUser(guest.id, this.sessionUser(target));
        } catch (e) {
          if (e instanceof GameError) {
            throw new HttpException(
              "The profile is already in this room: the merge is available after the game",
              HttpStatus.CONFLICT,
            );
          }
          throw e;
        }
      },
    );
    await this.authSession.login(req, res, (result as { data: { user: UserEntity } }).data.user);
    return result;
  }

  @Post("login")
  @HttpCode(200)
  async login(
    @Body() dto: SignInDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.signIn(
      { login: dto.login ?? dto.username ?? "", password: dto.password },
      this.accountCtx(req),
    );
    // only a confirmed mailbox gets a session; otherwise `data.next` says verify / migrate
    if (result.data.ok) await this.authSession.login(req, res, result.data.user);
    return result;
  }

  @Post("logout")
  @HttpCode(200)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authSession.logout(req, res);
    return { statusCode: 200 };
  }

  /** Current user; also refreshes the access cookie from the session. */
  @Auth(0)
  @Get("me")
  me(@AuthUser() auth: AuthPayload) {
    return this.authService.me(auth.sub.id);
  }

  @Auth(0)
  @Patch("update")
  update(@Body() updateDto: UpdateUserDto, @AuthUser() auth: AuthPayload) {
    // a user may only change their own account
    return this.authService.update({ ...updateDto, id: auth.sub.id });
  }

  @Auth(1)
  @Get("/search")
  findUserSearch(
    @Query() params: FindSearchUserDto,
    @AuthUser() token: AuthPayload,
  ) {
    return this.authService.findSearch(params, token);
  }
}
