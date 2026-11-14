import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from "class-validator";

import { AdminAuth, Auth } from "@middleware";
import { WordSetService } from "@services";
import { MAX_LIST_WORDS, MIN_LIST_WORDS, parseWordCsv, wordListIssues } from "../services/academy.rules";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

class WordRowDto {
  @IsString() @MaxLength(80) w: string;
  @IsString() @MaxLength(120) t: string;
  @IsOptional() @IsString() @MaxLength(40) topic?: string;
}

class CsvDto {
  @IsString() @MaxLength(200000) csv: string;
}

class SetDto {
  @IsString() @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(4) level?: string;
  @IsString() @MaxLength(8) language: string;
  @IsString() @MaxLength(8) translation: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => WordRowDto) words: WordRowDto[];
}

class PackDto extends SetDto {
  @IsInt() @Min(50) @Max(100000) priceUsdCents: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsBoolean() academyFree?: boolean;
}

/** Word sets of a player (Agency+ or the one-time unlock) and the shop window for ready packs. */
@Controller("word-sets")
export class WordSetsController {
  constructor(private readonly sets: WordSetService) {}

  @Auth(1) @Get()
  mine(@AuthUser() a: AuthPayload) {
    return this.sets.mine(a.sub.id);
  }

  @Auth(1) @Get("catalog")
  catalog(@AuthUser() a: AuthPayload) {
    return this.sets.catalog(a.sub.id);
  }

  /** Parses pasted or imported CSV (`word,translation,topic`) and reports repeats and empty translations. */
  @Auth(1) @Post("preview") @HttpCode(200)
  preview(@Body() dto: CsvDto) {
    const rows = parseWordCsv(dto.csv);
    return { rows, issues: wordListIssues(rows), enough: rows.length >= MIN_LIST_WORDS && rows.length <= MAX_LIST_WORDS };
  }

  @Auth(1) @Get(":id")
  one(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) {
    return this.sets.getCustom(a.sub.id, id);
  }

  @Auth(1) @Post() @HttpCode(200)
  create(@AuthUser() a: AuthPayload, @Body() dto: SetDto) {
    return this.sets.createCustom(a.sub.id, dto);
  }

  @Auth(1) @Put(":id")
  update(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: SetDto) {
    return this.sets.updateCustom(a.sub.id, id, dto);
  }

  @Auth(1) @Delete(":id")
  remove(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) {
    return this.sets.removeCustom(a.sub.id, id);
  }
}

/** Admin panel: ready word packs for sale (words, price, visibility). */
@Controller("admin/word-packs")
export class AdminWordPacksController {
  constructor(private readonly sets: WordSetService) {}

  @AdminAuth(10) @Get()
  list() {
    return this.sets.adminList();
  }

  @AdminAuth(10) @Get(":id")
  one(@Param("id", ParseIntPipe) id: number) {
    return this.sets.adminGet(id);
  }

  @AdminAuth(10) @Post() @HttpCode(200)
  create(@Body() dto: PackDto) {
    return this.sets.adminCreate(dto);
  }

  @AdminAuth(10) @Put(":id")
  update(@Param("id", ParseIntPipe) id: number, @Body() dto: PackDto) {
    return this.sets.adminUpdate(id, dto);
  }

  @AdminAuth(10) @Delete(":id")
  remove(@Param("id", ParseIntPipe) id: number) {
    return this.sets.adminRemove(id);
  }
}
