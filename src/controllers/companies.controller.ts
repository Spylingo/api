import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, Res } from "@nestjs/common";
import { IsString, MaxLength } from "class-validator";
import type { Response } from "express";

import { Auth } from "@middleware";
import { CompanyService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";
import type { Period } from "../services/company.rules";

class NameDto {
  @IsString() @MaxLength(60) name: string;
}

const periodOf = (p?: string): Period => (p === "w" || p === "m" || p === "y" ? p : "all");

/** Companies (Agency+): groups up to 24 and their statistics. Signed-in accounts only. */
@Controller("companies")
export class CompaniesController {
  constructor(private readonly companies: CompanyService) {}

  @Auth(1) @Get()
  mine(@AuthUser() a: AuthPayload) { return this.companies.mine(a.sub.id); }

  @Auth(1) @Post() @HttpCode(200)
  create(@AuthUser() a: AuthPayload, @Body() dto: NameDto) { return this.companies.create(a.sub.id, dto.name); }

  @Auth(1) @Post("join/:code") @HttpCode(200)
  join(@AuthUser() a: AuthPayload, @Param("code") code: string) { return this.companies.join(a.sub.id, code); }

  @Auth(1) @Get(":id")
  detail(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.companies.detail(id, a.sub.id); }

  @Auth(1) @Put(":id")
  rename(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: NameDto) { return this.companies.rename(id, a.sub.id, dto.name); }

  @Auth(1) @Delete(":id")
  remove(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.companies.remove(id, a.sub.id); }

  @Auth(1) @Post(":id/invite") @HttpCode(200)
  invite(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.companies.newInvite(id, a.sub.id); }

  /** Leave (no `userId`) or, for the owner, remove a member. */
  @Auth(1) @Delete(":id/members/:userId")
  leave(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Param("userId", ParseIntPipe) userId: number) {
    return this.companies.leave(id, a.sub.id, userId);
  }

  @Auth(1) @Get(":id/stats")
  stats(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Query("period") period?: string) {
    return this.companies.stats(id, a.sub.id, periodOf(period));
  }

  @Auth(1) @Get(":id/games.csv")
  async csv(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Res() res: Response) {
    const csv = await this.companies.exportCsv(id, a.sub.id);
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="company-${id}-games.csv"` }).send("﻿" + csv);
  }
}
