import { Body, Controller, Get, HttpCode, Post, Query } from "@nestjs/common";

import { Auth } from "@middleware";
import { ProgressService } from "@services";
import { AuthPayload } from "@utils/auth";
import { IsBoolean, IsInt } from "class-validator";
import { AuthUser } from "@utils/decorators";

class AnswerDto {
  @IsInt() id: number;
  @IsBoolean() known: boolean;
}

@Controller("progress")
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  /** Rank, XP, today's missions, achievements, language table and dictionary of the player. */
  @Auth(1)
  @Get("me")
  me(@AuthUser() auth: AuthPayload, @Query("tz") tz?: string) {
    return this.progress.overview(auth.sub.id, tz);
  }

  /** The next two-minute session of the dictionary words that are due. */
  @Auth(1)
  @Get("review")
  review(@AuthUser() auth: AuthPayload) {
    return this.progress.reviewSession(auth.sub.id);
  }

  @Auth(1)
  @Post("review")
  @HttpCode(200)
  answer(@AuthUser() auth: AuthPayload, @Body() dto: AnswerDto) {
    return this.progress.answerReview(auth.sub.id, dto.id, dto.known);
  }
}
