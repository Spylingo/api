import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { AcademyClassEntity, AcademyWordListEntity } from "@entities";
import { RoomStatus } from "@utils/constance/room";

import { RoomService } from "./room.service";
import { materializeCategory } from "./word-category";

const fail = (status: HttpStatus, code: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ message: code, code, ...extra }, status);

/** Cards of a lesson room: 24 words, the largest board a 25-word list can fill. */
export const LESSON_WORDS = 24;

/**
 * Lesson rooms. A word list is turned into a hidden category (so the game deals cards
 * from it like from any category), and the room is made with `classId` set.
 */
@Injectable()
export class AcademyLessonService {
  constructor(
    @InjectRepository(AcademyClassEntity) private readonly classes: Repository<AcademyClassEntity>,
    @InjectRepository(AcademyWordListEntity) private readonly lists: Repository<AcademyWordListEntity>,
    private readonly rooms: RoomService,
  ) {}

  /**
   * (Re)builds the hidden category of a list inside `m`: the words of the list in its
   * language with the translation, plus the category name. Returns the category id and
   * the ids of the two languages. Running it again replaces the old copy, so edits count.
   */
  async materialize(m: EntityManager, list: AcademyWordListEntity) {
    return materializeCategory(m, {
      column: "academyListId",
      id: list.id,
      prefix: `acad:${list.id}:`,
      name: list.name,
      language: list.language,
      translation: list.translation,
      words: list.words,
    });
  }

  /** The teacher starts a lesson: a room with the class word list, only for the class. Returns its code. */
  async startLesson(teacherId: number, classId: number): Promise<{ code: string }> {
    const klass = await this.classes.findOne({ where: { id: classId, teacherId } });
    if (!klass) throw fail(HttpStatus.NOT_FOUND, "CLASS_NOT_FOUND");
    if (!klass.wordListId) throw fail(HttpStatus.BAD_REQUEST, "NO_WORD_LIST");
    const list = await this.lists.findOne({ where: { id: klass.wordListId, teacherId } });
    if (!list) throw fail(HttpStatus.BAD_REQUEST, "NO_WORD_LIST");
    if (klass.mode === "translator" && list.language === list.translation) {
      throw fail(HttpStatus.UNPROCESSABLE_ENTITY, "LANGUAGE_UNAVAILABLE");
    }

    const mat = await this.classes.manager.transaction((m) => this.materialize(m, list));
    const coop = klass.mode === "coop";
    const created = await this.rooms.create({
      creator: teacherId,
      categoryWords: mat.category,
      languageWords: mat.wordLang,
      translationCard: true,
      translationWords: mat.transLang,
      countWords: LESSON_WORDS,
      mode: coop ? "coop" : "translator",
      teamsCount: coop ? 1 : 2,
      closeRoom: false,
    } as never);
    const code = String((created as { data: string }).data);
    await this.classes.query(`UPDATE room_entity SET "classId" = $1 WHERE code = $2`, [classId, code]);
    return { code };
  }

  /** The open lesson room of a class, if the teacher has started one. */
  async currentLesson(classId: number): Promise<{ code: string | null }> {
    const rows: { code: string }[] = await this.classes.query(
      `SELECT code FROM room_entity
        WHERE "classId" = $1 AND status IN ($2, $3)
        ORDER BY id DESC LIMIT 1`,
      [classId, RoomStatus.START, RoomStatus.PLAY],
    );
    return { code: rows[0]?.code ?? null };
  }
}
