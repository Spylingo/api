import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import {
  AddStudentsDto,
  ClassListDto,
  CreateClassDto,
  CreateListDto,
  CsvDto,
  JoinLoginDto,
  JoinLookupDto,
  MissionDto,
  NickDto,
  UpdateListDto,
} from "@dto/academy";
import { Auth } from "@middleware";
import { AcademyJoinService, AcademyLessonService, AcademyReportService, AcademyService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

/** The teacher's cabinet. Signed-in accounts only (guests have level 0). */
@Controller("academy")
export class AcademyController {
  constructor(
    private readonly academy: AcademyService,
    private readonly lessons: AcademyLessonService,
    private readonly reports: AcademyReportService,
  ) {}

  @Auth(1) @Get("me")
  overview(@AuthUser() a: AuthPayload) { return this.academy.overview(a.sub.id); }

  @Auth(1) @Post("classes")
  createClass(@AuthUser() a: AuthPayload, @Body() dto: CreateClassDto) { return this.academy.createClass(a.sub.id, dto); }

  @Auth(1) @Get("classes/:id")
  getClass(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.academy.getClass(a.sub.id, id); }

  @Auth(1) @Patch("classes/:id")
  setClassList(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: ClassListDto) {
    return this.academy.setClassList(a.sub.id, id, dto.wordListId ?? null);
  }

  @Auth(1) @Delete("classes/:id")
  deleteClass(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.academy.deleteClass(a.sub.id, id); }

  @Auth(1) @Post("classes/:id/students")
  addStudents(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: AddStudentsDto) {
    return this.academy.addStudents(a.sub.id, id, dto.text);
  }

  @Auth(1) @Post("classes/:id/students/:sid/pin")
  @HttpCode(200)
  resetPin(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Param("sid", ParseIntPipe) sid: number) {
    return this.academy.resetPin(a.sub.id, id, sid);
  }

  @Auth(1) @Delete("classes/:id/students/:sid")
  removeStudent(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Param("sid", ParseIntPipe) sid: number) {
    return this.academy.removeStudent(a.sub.id, id, sid);
  }

  @Auth(1) @Put("classes/:id/mission")
  setMission(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: MissionDto) {
    return this.academy.setMission(a.sub.id, id, dto);
  }

  /** Starts a lesson: a room with the class word list that only the class can join. */
  @Auth(1) @Post("classes/:id/lesson")
  @HttpCode(200)
  startLesson(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) {
    return this.lessons.startLesson(a.sub.id, id);
  }

  /** Class report: summary and words for everyone; students, mission board and CSV for the Academy plan. */
  @Auth(1) @Get("classes/:id/report")
  report(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) {
    return this.reports.report(a.sub.id, id);
  }

  @Auth(1) @Get("classes/:id/report.csv")
  async reportCsv(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Res() res: Response) {
    const csv = await this.reports.exportCsv(a.sub.id, id);
    res
      .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="class-${id}-report.csv"` })
      .send("\uFEFF" + csv);
  }

  @Auth(1) @Get("ready-lists")
  readyLists() { return this.academy.readyLists(); }

  @Auth(1) @Post("ready-lists/:id/copy") @HttpCode(200)
  copyReady(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.academy.copyReadyList(a.sub.id, id); }

  @Auth(1) @Get("lists")
  lists(@AuthUser() a: AuthPayload) { return this.academy.getLists(a.sub.id); }

  @Auth(1) @Post("lists/csv")
  @HttpCode(200)
  csv(@Body() dto: CsvDto) { return this.academy.previewCsv(dto.text); }

  @Auth(1) @Post("lists")
  createList(@AuthUser() a: AuthPayload, @Body() dto: CreateListDto) { return this.academy.createList(a.sub.id, dto); }

  @Auth(1) @Get("lists/:id")
  getList(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.academy.getList(a.sub.id, id); }

  @Auth(1) @Patch("lists/:id")
  updateList(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number, @Body() dto: UpdateListDto) {
    return this.academy.updateList(a.sub.id, id, dto);
  }

  @Auth(1) @Delete("lists/:id")
  deleteList(@AuthUser() a: AuthPayload, @Param("id", ParseIntPipe) id: number) { return this.academy.deleteList(a.sub.id, id); }
}

/** Student entry: class code, "who are you", PIN, call sign. No account, no email. */
@Controller("academy/join")
export class AcademyJoinController {
  constructor(private readonly join: AcademyJoinService) {}

  @Post("lookup") @HttpCode(200)
  lookup(@Req() req: Request, @Body() dto: JoinLookupDto) { return this.join.lookup(req, dto.code); }

  @Post("login") @HttpCode(200)
  login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() dto: JoinLoginDto) {
    return this.join.login(req, res, dto);
  }

  @Get("nicks")
  nicks(@Query("lang") lang = "en") { return this.join.nicks(lang); }

  @Post("nick") @HttpCode(200)
  nick(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() dto: NickDto) {
    return this.join.setNick(req, res, dto.nick);
  }

  @Get("lesson")
  lesson(@Req() req: Request) { return this.join.lesson(req); }

  @Get("me")
  me(@Req() req: Request) { return this.join.me(req); }

  @Post("logout") @HttpCode(200)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.join.logout(req, res); }
}
