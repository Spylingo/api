import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Res } from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsObject,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import type { Response } from "express";

import { AdminAuth } from "@middleware";
import { MailCampaignService, MailReplyService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

class ListQuery {
  @IsOptional() @IsIn(["all", "unread", "school", "support", "archive", "spam"]) filter?: "all" | "unread" | "school" | "support" | "archive" | "spam";
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

class PatchThreadDto {
  @IsOptional() @IsIn(["new", "answered", "archived", "spam"]) status?: "new" | "answered" | "archived" | "spam";
  @IsOptional() @IsIn(["school", "support", "bounce"]) label?: "school" | "support" | "bounce";
}

class FileDto {
  @IsString() @MaxLength(255) name: string;
  @IsOptional() @IsString() @MaxLength(120) contentType?: string;
  @IsString() contentBase64: string;
}

class ReplyDto {
  @IsString() @MaxLength(20000) text: string;
  @IsOptional() @IsBoolean() branded?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => FileDto) attachments?: FileDto[];
}

export class AudienceDto {
  @IsIn(["users", "group", "all"]) mode: "users" | "group" | "all";
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsInt({ each: true }) @Min(1, { each: true }) userIds?: number[];
  @IsOptional() @IsIn(["agency", "teachers"]) group?: "agency" | "teachers";
  @IsOptional() @IsInt() @Min(1) @Max(3650) active?: number;
}

export class CampaignDto {
  @IsString() @MaxLength(300) subject: string;
  @IsOptional() @IsString() @MaxLength(300) preheader?: string;
  @IsString() @MaxLength(50000) body: string;
  @IsIn(["service", "news"]) kind: "service" | "news";
  @IsObject() @ValidateNested() @Type(() => AudienceDto) audience: AudienceDto;
}

class SendDto {
  /** for "everybody": the word ВСІМ */
  @IsOptional() @IsString() confirm?: string;
}

class ScheduleDto extends SendDto {
  @IsDateString() at: string;
}

class CountQuery {
  @IsIn(["users", "group", "all"]) mode: "users" | "group" | "all";
  @IsOptional() @IsIn(["agency", "teachers"]) group?: "agency" | "teachers";
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3650) active?: number;
  /** comma separated ids */
  @IsOptional() @IsString() @MaxLength(2000) userIds?: string;
  @IsIn(["service", "news"]) kind: "service" | "news";
}

/**
 * Admin Inbox. Only with an `admin_session` (password + 2FA); every non-GET call
 * (status change, reply) is written to `admin_audit_log` by the guard.
 */
@AdminAuth(2)
@Controller("admin/mail")
export class AdminMailController {
  constructor(
    private readonly mail: MailReplyService,
    private readonly campaigns: MailCampaignService,
  ) {}

  @Get("threads")
  list(@Query() q: ListQuery) {
    return this.mail.list(q);
  }

  @Get("threads/:id")
  get(@Param("id", ParseIntPipe) id: number) {
    return this.mail.get(id);
  }

  @Patch("threads/:id")
  patch(@Param("id", ParseIntPipe) id: number, @Body() dto: PatchThreadDto) {
    return this.mail.patch(id, dto);
  }

  @Post("threads/:id/reply")
  @HttpCode(200)
  reply(@Param("id", ParseIntPipe) id: number, @Body() dto: ReplyDto, @AuthUser() auth: AuthPayload) {
    return this.mail.reply(id, auth.sub.id, dto);
  }

  @Get("attachments/:id")
  async attachment(@Param("id", ParseIntPipe) id: number, @Res() res: Response) {
    const file = await this.mail.attachment(id);
    res.type(file.contentType);
    // always a download: a received html/svg file must never run on our origin
    res.setHeader("Content-Security-Policy", "sandbox");
    res.download(file.abs, file.name);
  }

  // ---- mailings

  @Get("users")
  searchUsers(@Query("q") q: string) {
    return this.campaigns.searchUsers(q);
  }

  @Get("campaigns")
  listCampaigns() {
    return this.campaigns.list();
  }

  @Get("audience-count")
  audienceCount(@Query() q: CountQuery, @AuthUser() auth: AuthPayload) {
    const userIds = (q.userIds ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
    return this.campaigns.count({ mode: q.mode, group: q.group, active: q.active, userIds }, q.kind, auth.sub.level);
  }

  @Post("campaigns")
  createCampaign(@Body() dto: CampaignDto, @AuthUser() auth: AuthPayload) {
    return this.campaigns.create(dto, auth.sub.id, auth.sub.level);
  }

  @Post("campaigns/:id/test")
  @HttpCode(200)
  testCampaign(@Param("id", ParseIntPipe) id: number, @AuthUser() auth: AuthPayload) {
    return this.campaigns.test(id, auth.sub.id);
  }

  @Post("campaigns/:id/schedule")
  @HttpCode(200)
  scheduleCampaign(@Param("id", ParseIntPipe) id: number, @Body() dto: ScheduleDto, @AuthUser() auth: AuthPayload) {
    return this.campaigns.schedule(id, new Date(dto.at), auth.sub.level, dto.confirm);
  }

  @Post("campaigns/:id/send")
  @HttpCode(200)
  sendCampaign(@Param("id", ParseIntPipe) id: number, @Body() dto: SendDto, @AuthUser() auth: AuthPayload) {
    return this.campaigns.send(id, auth.sub.level, dto.confirm);
  }
}
