import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { typeHttpResponse } from "@utils/types";
import {
  CategoryWordEntity,
  LanguageEntity,
  RoomEntity,
  RoomWordsEntity,
  TeamEntity,
  UserEntity,
  WordsEntity,
} from "@entities";
import { CreateRoomDto, FindAllRoomDto } from "@dto/room";
import { findPaginationWithParams, pickTeamColors } from "@utils/helpers";
import {
  errorMessageValidation,
  passwordRoomRegEx,
  RoomStatus,
  WordType,
  WORDS_COUNTS,
} from "@utils/constance";
import { DefaultIdDto } from "@utils/class";
import { buildDeal, maxTeamsForWords, TEAM_COLORS } from "./game.rules";

@Injectable()
export class RoomService {
  constructor(
    @InjectRepository(RoomEntity)
    private readonly room: Repository<RoomEntity>,
    @InjectRepository(TeamEntity)
    private readonly team: Repository<TeamEntity>,
    @InjectRepository(UserEntity)
    private readonly user: Repository<UserEntity>,
    @InjectRepository(CategoryWordEntity)
    private readonly categoryWord: Repository<CategoryWordEntity>,
    @InjectRepository(LanguageEntity)
    private readonly language: Repository<LanguageEntity>,
    @InjectRepository(WordsEntity)
    private readonly words: Repository<WordsEntity>,
    @InjectRepository(RoomWordsEntity)
    private readonly roomWords: Repository<RoomWordsEntity>,
  ) {}

  async getCreateParams(): Promise<
    typeHttpResponse<{
      categories: CategoryWordEntity[];
    }>
  > {
    try {
      const categories = await this.categoryWord.find({
        relations: ["word", "word.languages"],
      });

      if (categories.length === 0) {
        throw new HttpException(
          errorMessageValidation.isNotFound("category words"),
          HttpStatus.NOT_FOUND,
        );
      }

      return {
        statusCode: HttpStatus.CREATED,
        data: { categories },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  private isWordsCount(value: unknown): value is (typeof WORDS_COUNTS)[number] {
    return WORDS_COUNTS.some((count) => count === value);
  }

  async create(
    createRoomDto: CreateRoomDto,
  ): Promise<typeHttpResponse<string>> {
    try {
      const room = new RoomEntity();

      const user = await this.user.findOne({
        where: { id: createRoomDto.creator },
      });
      if (user) {
        room.creator = createRoomDto.creator;
      } else {
        throw new HttpException(
          errorMessageValidation.isNotFound("creator"),
          HttpStatus.NOT_FOUND,
        );
      }

      let categoryRoom: CategoryWordEntity | undefined;
      const categoryWord = await this.categoryWord.findOne({
        where: { id: createRoomDto.categoryWords },
      });
      if (categoryWord) {
        room.categoryWords = createRoomDto.categoryWords;
        categoryRoom = categoryWord;
      } else {
        throw new HttpException(
          errorMessageValidation.isNotFound("category"),
          HttpStatus.NOT_FOUND,
        );
      }

      const language = await this.language.findOne({
        where: { id: createRoomDto.languageWords },
      });
      if (language) {
        room.languageWords = createRoomDto.languageWords;
      } else {
        throw new HttpException(
          errorMessageValidation.isNotFound("language"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (!this.isWordsCount(createRoomDto.countWords)) {
        throw new HttpException(
          errorMessageValidation.isNotFound("count word"),
          HttpStatus.BAD_REQUEST,
        );
      }
      room.countWords = createRoomDto.countWords;

      const teamsCount = createRoomDto.teamsCount ?? 2;
      if (teamsCount > maxTeamsForWords(createRoomDto.countWords)) {
        throw new HttpException(
          errorMessageValidation.isNotFound("teams count"),
          HttpStatus.BAD_REQUEST,
        );
      }
      room.teamsCount = teamsCount;

      if (createRoomDto.translationCard) {
        const language = await this.language.findOne({
          where: { id: createRoomDto.translationWords },
        });
        if (language) {
          room.translationCard = createRoomDto.translationCard;
          room.translationWords = createRoomDto.translationWords;
        } else {
          throw new HttpException(
            errorMessageValidation.isNotFound("translation"),
            HttpStatus.NOT_FOUND,
          );
        }
      } else {
        room.translationCard = false;
        room.translationWords = undefined;
      }

      room.status = RoomStatus.START;

      if (createRoomDto.closeRoom) {
        room.closeRoom = createRoomDto.closeRoom;
        room.password = createRoomDto.password;
      } else {
        room.closeRoom = false;
        room.password = undefined;
      }

      if (typeof createRoomDto.timeForStart === "number") {
        room.timeForStart = createRoomDto.timeForStart;
      } else {
        room.timeForStart = 90;
      }

      if (typeof createRoomDto.timeForRound === "number") {
        room.timeForRound = createRoomDto.timeForRound;
      } else {
        room.timeForRound = 60;
      }

      if (typeof createRoomDto.timeForBreak === "number") {
        room.timeForBreak = createRoomDto.timeForBreak;
      } else {
        room.timeForBreak = 30;
      }

      if (typeof createRoomDto.timeForGuess === "number") {
        room.timeForGuess = createRoomDto.timeForGuess;
      } else {
        room.timeForGuess = 15;
      }

      const newRoom = await this.room.save(room);

      for (const color of pickTeamColors(teamsCount, createRoomDto.teamColors)) {
        const team = new TeamEntity();
        team.room = newRoom.id;
        team.color = color;
        await this.team.save(team);
      }

      await this.generateCards(newRoom.id);

      return {
        statusCode: HttpStatus.CREATED,
        data: room.code,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  /**
   * Makes the room have exactly `count` teams: keeps existing teams in id order,
   * deletes surplus ones from the end, adds unused palette colors in palette order.
   */
  async reconcileTeams(roomId: number, count: number): Promise<void> {
    const teams = await this.team.find({
      where: { room: { id: roomId } as any },
      order: { id: "ASC" },
    });

    if (teams.length > count) {
      await this.team.remove(teams.slice(count));
      return;
    }

    const used = new Set(teams.map((t) => t.color));
    const free = TEAM_COLORS.filter((c) => !used.has(c));
    for (let i = teams.length; i < count; i++) {
      const color = free.shift();
      if (!color) break;
      const team = new TeamEntity();
      team.room = roomId;
      team.color = color;
      await this.team.save(team);
    }
  }

  private async countUsableWords(categoryId: number): Promise<number> {
    const rows: { count: string }[] = await this.words.query(
      `SELECT COUNT(DISTINCT words.id) AS count
         FROM words_entity words
         JOIN words_language_entity words_language ON words.id = words_language.word
        WHERE words.lang = false
          AND (
            EXISTS (SELECT 1 FROM category_word_entity c WHERE c.id = $1 AND c."isAll")
            OR EXISTS (
              SELECT 1 FROM category_list_words_entity category_list_words
               WHERE category_list_words.word = words.id AND category_list_words.category = $1
            )
          )`,
      [categoryId],
    );
    return Number(rows[0]?.count ?? 0);
  }

  async generateCards(roomId: number): Promise<void> {
    const room: any = await this.room.findOne({
      where: { id: roomId },
      loadRelationIds: { relations: ["categoryWords"] },
    });
    if (!room) {
      throw new HttpException(
        errorMessageValidation.isNotFound("room"),
        HttpStatus.NOT_FOUND,
      );
    }

    const categoryId = Number(room.categoryWords);
    const total = Number(room.countWords);
    if (!this.isWordsCount(total)) {
      throw new HttpException(
        errorMessageValidation.isNotFound("count word"),
        HttpStatus.NOT_FOUND,
      );
    }

    const teams: any[] = await this.team.find({
      where: { room: { id: roomId } as any },
      order: { id: "ASC" },
    });
    if (teams.length !== Number(room.teamsCount)) {
      throw new HttpException(
        errorMessageValidation.isNotFound("team"),
        HttpStatus.NOT_FOUND,
      );
    }

    // Fetch words first: old cards are replaced only when enough words exist.
    const words: WordsEntity[] = await this.words.query(
      `
            SELECT
                words.id AS id,
                json_agg(DISTINCT to_jsonb(json_build_object('id', words_language.id, 'word', words_language.word))) AS languages,
                json_agg(DISTINCT to_jsonb(json_build_object('id', category_list_words.id, 'category', category_list_words.category))) AS categories
            FROM
                words_entity words
                    JOIN
                words_language_entity words_language ON words.id = words_language.word
                    JOIN
                category_list_words_entity category_list_words ON words.id = category_list_words.word
            WHERE words.lang = false
              AND (
                category_list_words.category = $1
                OR EXISTS (SELECT 1 FROM category_word_entity c WHERE c.id = $1 AND c."isAll")
              )
            GROUP BY
                words.id
            ORDER BY
                RANDOM()
            LIMIT $2;
      `,
      [categoryId, total],
    );

    if (words.length !== total) {
      throw new HttpException(
        errorMessageValidation.isNotFound("words"),
        HttpStatus.NOT_FOUND,
      );
    }

    const starterIndex = Math.floor(Math.random() * teams.length);
    const deal = buildDeal(total, teams.length, starterIndex);

    await this.roomWords
      .createQueryBuilder()
      .delete()
      .where('"room" = :roomId', { roomId })
      .execute();

    await Promise.all(
      deal.map(async (card, key) => {
        const newWordRoom = new RoomWordsEntity();
        newWordRoom.words = words[key].id as any;
        newWordRoom.room = room.id;
        newWordRoom.guessWord = false;
        newWordRoom.team = card.kind === "team" ? teams[card.team].id : null;
        newWordRoom.typeWords =
          card.kind === "team"
            ? WordType.ANSWER
            : card.kind === "assassin"
              ? WordType.REMOVE
              : WordType.SKIP;
        await this.roomWords.save(newWordRoom);
      }),
    );
  }

  /**
   * Applies new settings to a room that has not started yet.
   * Returns true when the cards had to be regenerated.
   */
  async updateSettings(
    roomId: number,
    settings: Partial<CreateRoomDto>,
  ): Promise<boolean> {
    const room: any = await this.room.findOne({
      where: { id: roomId },
      loadRelationIds: { relations: ["categoryWords"] },
    });
    if (!room) {
      throw new HttpException(
        errorMessageValidation.isNotFound("room"),
        HttpStatus.NOT_FOUND,
      );
    }
    const bad = (field: string) =>
      new HttpException(
        errorMessageValidation.isNotFound(field),
        HttpStatus.BAD_REQUEST,
      );

    let regenerate = false;

    if (
      settings.countWords !== undefined &&
      settings.countWords !== Number(room.countWords)
    ) {
      if (!this.isWordsCount(settings.countWords)) {
        throw bad("count word");
      }
      room.countWords = settings.countWords;
      regenerate = true;
    }

    const maxTeams = maxTeamsForWords(Number(room.countWords));
    const currentTeams = Number(room.teamsCount ?? 2);
    if (settings.teamsCount !== undefined) {
      if (![2, 3, 4].includes(settings.teamsCount) || settings.teamsCount > maxTeams) {
        throw bad("teams count");
      }
      if (settings.teamsCount !== currentTeams) {
        room.teamsCount = settings.teamsCount;
        regenerate = true;
      }
    } else if (currentTeams > maxTeams) {
      room.teamsCount = maxTeams;
      regenerate = true;
    }

    if (
      settings.categoryWords !== undefined &&
      settings.categoryWords !== Number(room.categoryWords)
    ) {
      if (
        !(await this.categoryWord.findOne({
          where: { id: settings.categoryWords },
        }))
      ) {
        throw bad("category");
      }
      room.categoryWords = settings.categoryWords;
      regenerate = true;
    }

    if (settings.languageWords !== undefined) {
      if (!(await this.language.findOne({ where: { id: settings.languageWords } }))) {
        throw bad("language");
      }
      room.languageWords = settings.languageWords;
    }

    if (settings.translationCard !== undefined) {
      if (settings.translationCard) {
        const id = settings.translationWords ?? Number(room.translationWords?.id);
        if (!(await this.language.findOne({ where: { id } }))) {
          throw bad("translation");
        }
        room.translationCard = true;
        room.translationWords = id;
      } else {
        room.translationCard = false;
        room.translationWords = null;
      }
    }

    if (settings.closeRoom !== undefined) {
      if (settings.closeRoom) {
        if (
          typeof settings.password !== "string" ||
          !passwordRoomRegEx.test(settings.password)
        ) {
          throw new HttpException(
            errorMessageValidation.passwordRoom,
            HttpStatus.BAD_REQUEST,
          );
        }
        room.closeRoom = true;
        room.password = settings.password;
      } else {
        room.closeRoom = false;
        room.password = null;
      }
    }

    for (const field of [
      "timeForStart",
      "timeForBreak",
      "timeForRound",
      "timeForGuess",
    ] as const) {
      const raw: unknown = settings[field];
      if (raw !== undefined && raw !== null) {
        const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw bad(field);
        }
        room[field] = Math.min(600, Math.max(5, Math.round(value)));
      }
    }

    if (regenerate) {
      const usable = await this.countUsableWords(Number(room.categoryWords));
      if (usable < Number(room.countWords)) {
        throw bad("words");
      }
    }

    await this.room.save(room);
    if (regenerate) {
      await this.reconcileTeams(roomId, Number(room.teamsCount));
      await this.generateCards(roomId);
    }
    return regenerate;
  }

  async findAll(
    params: FindAllRoomDto,
  ): Promise<typeHttpResponse<{ list: RoomEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "creator": {
            return "RC.id";
          }
          case "language": {
            return "RLW.language";
          }
          case "count": {
            return "R.countWords";
          }
          case "status": {
            return "R.status";
          }
          case "close": {
            return "R.closeRoom";
          }
          case "category": {
            return "WS.text";
          }
          case "translation": {
            return "RTW.language";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.room,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            {
              join: "R.creator",
              select: "RC",
            },
            {
              join: "R.categoryWords",
              select: "RCWO",
            },
            {
              join: "RCWO.word",
              select: "CW",
            },
            {
              join: "R.languageWords",
              select: "RLW",
            },
            {
              join: "R.translationWords",
              select: "RTW",
            },
            {
              join: "CW.languages",
              select: "WS",
            },
            {
              join: "WS.language",
              select: "WLL",
            },
          ],
          integerLike: ["RC.id", "R.id", "R.countWords", "R.closeRoom"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list = data.list.map((request: any) => {
        return { ...request, creator: request.creator.id };
      });

      return {
        statusCode: HttpStatus.OK,
        data: { list, pages: data.pages },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findOne(code: string): Promise<typeHttpResponse<RoomEntity>> {
    try {
      if (!code) {
        throw new HttpException(
          errorMessageValidation.empty("code"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (typeof code !== "string") {
        throw new HttpException(
          errorMessageValidation.type("code", "string"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const room = await this.room.findOne({
        where: { code },
        relations: [
          "teams",
          "roomWords",
          "roomWords.words.languages",
          "roomWords.team",
        ],
        transaction: true,
      });

      if (!room) {
        throw new HttpException(
          errorMessageValidation.isNotFound("room"),
          HttpStatus.NOT_FOUND,
        );
      }

      // Card colours are secret: the live board is served over the socket.
      room.roomWords = (room.roomWords ?? []).map((word: any) =>
        word.guessWord ? word : { ...word, team: null, typeWords: null },
      );
      delete room.password;

      return { statusCode: HttpStatus.OK, data: room };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const room = await this.room.findOne({ where: { id } });
      if (!room) {
        throw new HttpException(
          errorMessageValidation.isNotFound("room"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.room.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
