import { Body, Controller, Get, HttpCode, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import {
  AdminLoginDto,
  AdminTicketDto,
  AdminTotpConfirmDto,
  AdminTotpDto,
} from "@dto/auth";
import { AdminAuth } from "@middleware";
import { AdminAuthService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

/** Admin panel sign-in: password → TOTP (or first-time setup) → `admin_session` cookie. */
@Controller("admin/auth")
export class AdminAuthController {
  constructor(private readonly adminAuth: AdminAuthService) {}

  @Post("login")
  @HttpCode(200)
  login(
    @Body() dto: AdminLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.adminAuth.login(req, res, dto.username, dto.password);
  }

  @Post("totp")
  @HttpCode(200)
  totp(
    @Body() dto: AdminTotpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.adminAuth.totp(req, res, dto);
  }

  @Post("totp/setup")
  @HttpCode(200)
  setup(@Body() dto: AdminTicketDto) {
    return this.adminAuth.setupStart(dto.ticket);
  }

  @Post("totp/confirm")
  @HttpCode(200)
  confirm(
    @Body() dto: AdminTotpConfirmDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.adminAuth.setupConfirm(req, res, dto.ticket, dto.code);
  }

  @Post("logout")
  @HttpCode(200)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.adminAuth.logout(req, res);
  }

  @AdminAuth(2)
  @Get("me")
  me(@AuthUser() auth: AuthPayload) {
    return this.adminAuth.me(auth.sub.id);
  }
}
