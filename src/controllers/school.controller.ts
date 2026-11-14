import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from "@nestjs/common";
import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

import { AdminAuth, Auth } from "@middleware";
import { AcademyService, SchoolService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

class LeadDto {
  @IsString() @MaxLength(120) institution: string;
  @IsString() @MaxLength(80) city: string;
  @IsInt() @Min(1) @Max(10000) teachers: number;
  @IsString() @MaxLength(80) contactName: string;
  @IsString() @MaxLength(80) position: string;
  @IsEmail() @MaxLength(120) email: string;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  @IsBoolean() consent: boolean;
}

class ShareDto {
  @IsBoolean() share: boolean;
}

/** The School plan, teacher side: the public application form, my school, invitations, shared lists. */
@Controller("academy/school")
export class SchoolController {
  constructor(
    private readonly school: SchoolService,
    private readonly academy: AcademyService,
  ) {}

  /** The application form on the landing page: no account needed. */
  @Post("lead") @HttpCode(200)
  lead(@Body() dto: LeadDto) { return this.school.submitLead(dto); }

  @Auth(1) @Get()
  mine(@AuthUser() a: AuthPayload) { return this.school.mine(a.sub.id); }

  @Auth(1) @Post("invite") @HttpCode(200)
  invite(@AuthUser() a: AuthPayload) { return this.school.newInvite(a.sub.id); }

  @Auth(1) @Post("join/:code") @HttpCode(200)
  join(@AuthUser() a: AuthPayload, @Param("code") code: string) { return this.school.join(a.sub.id, code); }

  @Auth(1) @Delete("members/:userId")
  remove(@AuthUser() a: AuthPayload, @Param("userId", ParseIntPipe) userId: number) { return this.school.removeMember(a.sub.id, userId); }

  @Auth(1) @Put("lists/:id/share")
  share(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: ShareDto) {
    return this.academy.shareList(a.sub.id, id, dto.share);
  }
}

class CreateSchoolDto {
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) seats?: number;
  @IsOptional() @IsString() paidUntil?: string | null;
  @IsString() @MaxLength(80) adminUsername: string;
}

class UpdateSchoolDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) seats?: number;
  @IsOptional() @IsString() paidUntil?: string | null;
}

class HandledDto {
  @IsBoolean() handled: boolean;
}

/** Admin panel: applications of schools and the schools themselves. */
@Controller("admin/schools")
export class AdminSchoolsController {
  constructor(private readonly school: SchoolService) {}

  @AdminAuth(10) @Get("leads")
  leads() { return this.school.adminLeads(); }

  @AdminAuth(10) @Put("leads/:id")
  lead(@Param("id", ParseIntPipe) id: number, @Body() dto: HandledDto) { return this.school.markLead(id, dto.handled); }

  @AdminAuth(10) @Get()
  list() { return this.school.adminSchools(); }

  @AdminAuth(10) @Post() @HttpCode(200)
  create(@Body() dto: CreateSchoolDto) { return this.school.adminCreate(dto); }

  @AdminAuth(10) @Put(":id")
  update(@Param("id", ParseIntPipe) id: number, @Body() dto: UpdateSchoolDto) { return this.school.adminUpdate(id, dto); }
}
