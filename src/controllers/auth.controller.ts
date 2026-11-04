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

import { AuthService, AuthSessionService } from "@services";
import { GameService } from "services/game.service";
import { GameError } from "services/game.types";
import {
  CreateUserDto,
  LoginDto,
  UpdateUserDto,
  FindSearchUserDto,
  GuestDto,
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
  ) {}

  private sessionUser(user: UserEntity) {
    return {
      id: user.id,
      username: user.username,
      color: user.color,
      avatar: user.avatar?.path ?? null,
      guest: false,
    };
  }

  @Post("registration")
  async registration(
    @Body() createUserDto: CreateUserDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.registration(createUserDto);
    await this.authSession.login(req, res, (result as { data: { user: UserEntity } }).data.user);
    return result;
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

  @Auth(0)
  @Get("username-free")
  usernameFree(
    @Query("username") username: string,
    @AuthUser() auth: AuthPayload,
  ) {
    return this.authService.usernameFree(auth.sub.id, String(username ?? "").trim());
  }

  /** Guest -> account, keeping the same record (see `AuthService.upgradeGuest`). */
  @Auth(0)
  @Post("guest/upgrade")
  @HttpCode(200)
  async upgradeGuest(
    @Body() dto: CreateUserDto,
    @AuthUser() auth: AuthPayload,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.upgradeGuest(auth.sub.id, dto);
    const user = (result as { data: { user: UserEntity } }).data.user;
    await this.authSession.login(req, res, user);
    await this.gameService.refreshUser(this.sessionUser(user));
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
    @Body() loginDto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(loginDto);
    await this.authSession.login(req, res, (result as { data: { user: UserEntity } }).data.user);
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
