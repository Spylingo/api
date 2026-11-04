import { HttpException, HttpStatus, Injectable } from "@nestjs/common";

import { typeHttpResponse } from "@utils/types";
import { InjectRepository } from "@nestjs/typeorm";
import {
  RoomEntity,
  RoomWordsEntity,
  TeamEntity,
  WordsLanguageEntity,
} from "@entities";
import { Repository } from "typeorm";
import { findPaginationWithParams } from "@utils/helpers";
import { FindAllRoomWordDto } from "@dto/room-words";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Injectable()
export class RoomWordsService {
  constructor(
    @InjectRepository(RoomWordsEntity)
    private readonly roomWords: Repository<RoomWordsEntity>,
    @InjectRepository(WordsLanguageEntity)
    private readonly wordsLanguage: Repository<WordsLanguageEntity>,
  ) {}

  async findAll(
    params: FindAllRoomWordDto,
  ): Promise<typeHttpResponse<{ list: RoomWordsEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "room": {
            return "RO.id";
          }
          case "team": {
            return "TE.id";
          }
          case "type": {
            return "R.typeWords";
          }
          case "text": {
            return "WL.text";
          }
          case "guess": {
            return "R.guessWord";
          }
          default: {
            return "R.id";
          }
        }
      };

      const data = await findPaginationWithParams(
        this.roomWords,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            {
              join: "R.words",
              select: "W",
            },
            {
              join: "R.room",
              select: "RO",
            },
            {
              join: "R.team",
              select: "TE",
            },
            {
              join: "W.languages",
              select: "WL",
            },
          ],
          integerLike: ["R.id", "TE.id", "RO.id", "R.guessWord"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list = await Promise.all(
        data.list.map(async (cat: any) => {
          cat.words.languages = await this.wordsLanguage
            .createQueryBuilder("W")
            .where("W.word = :word", { word: cat.words.id })
            .getMany();
          return cat;
        }),
      );

      return {
        statusCode: HttpStatus.OK,
        data: { list, pages: data.pages },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findOne(id: number): Promise<typeHttpResponse<RoomWordsEntity>> {
    try {
      if (!id) {
        throw new HttpException(
          errorMessageValidation.empty("Id"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (typeof id !== "number") {
        throw new HttpException(
          errorMessageValidation.type("Id", "number"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const roomWord = await this.roomWords.findOne({
        where: { id },
        relations: ["id_words", "id_type_words", "id_words.languages"],
        transaction: true,
      });

      if (!roomWord) {
        throw new HttpException(
          errorMessageValidation.isNotFound("room words"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK, data: roomWord };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const roomWord = await this.roomWords.findOne({ where: { id } });

      if (!roomWord) {
        throw new HttpException(
          errorMessageValidation.isNotFound("room words"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.roomWords.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
