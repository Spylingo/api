import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { typeHttpResponse } from "@utils/types";
import {
  CategoryWordEntity,
  LanguageEntity,
  WordsEntity,
  WordsLanguageEntity,
} from "@entities";
import {
  CreateCategoryWordDto,
  FindAllCategoryWordsDto,
  UpdateCategoryWordDto,
} from "@dto/category-words";
import { findPaginationWithParams } from "@utils/helpers";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Injectable()
export class CategoryWordsService {
  constructor(
    @InjectRepository(CategoryWordEntity)
    private readonly categoryWords: Repository<CategoryWordEntity>,
    @InjectRepository(WordsEntity)
    private readonly words: Repository<WordsEntity>,
    @InjectRepository(WordsLanguageEntity)
    private readonly wordsLanguage: Repository<WordsLanguageEntity>,
    @InjectRepository(LanguageEntity)
    private readonly language: Repository<LanguageEntity>,
  ) {}

  async create(
    createCategoryWordDto: CreateCategoryWordDto,
  ): Promise<typeHttpResponse<CategoryWordEntity>> {
    try {
      const languages = await this.language.find();

      if (createCategoryWordDto.languages.length !== languages.length) {
        throw new HttpException(
          errorMessageValidation.incorrect("languages"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newWords = new WordsEntity();
      newWords.lang = true;
      newWords.identifier = "";
      const saveWords = await this.words.save(newWords);

      await Promise.all(
        createCategoryWordDto.languages.map(async (lang) => {
          const newWordsLang = new WordsLanguageEntity();
          newWordsLang.word = saveWords.id;
          if (!languages.find((lan) => lan.id === lang.id)) {
            throw new HttpException(
              errorMessageValidation.isNotFound("language"),
              HttpStatus.BAD_REQUEST,
            );
          }
          if (lang.text.trim() === "") {
            throw new HttpException(
              errorMessageValidation.empty("language"),
              HttpStatus.BAD_REQUEST,
            );
          }
          newWordsLang.language = lang.id;
          newWordsLang.text = lang.text.toLowerCase();
          await this.wordsLanguage.save(newWordsLang);
        }),
      );

      const newCategoryWords = new CategoryWordEntity();
      newCategoryWords.word = saveWords.id;

      return {
        statusCode: HttpStatus.CREATED,
        data: await this.categoryWords.save(newCategoryWords),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAll(
    params: FindAllCategoryWordsDto,
  ): Promise<typeHttpResponse<{ list: CategoryWordEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "text": {
            return "WL.text";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.categoryWords,
        {
          ...params,
          sortBy: getBy(params.sortBy),
          likeBy: getBy(params.likeBy),
        },
        {
          relations: [
            {
              join: "R.word",
              select: "W",
            },
            {
              select: "WL",
              join: "W.languages",
            },
            { select: "L", join: "WL.language" },
          ],
          integerLike: ["R.id"],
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
          cat.word.languages = await this.wordsLanguage
            .createQueryBuilder("W")
            .where("W.word = :word", { word: cat.word.id })
            .leftJoinAndSelect("W.language", "L")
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

  async findOne(id: number): Promise<typeHttpResponse<CategoryWordEntity>> {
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

      const categoryWords = await this.categoryWords.findOne({
        where: { id },
        relations: ["word", "word.languages"],
      });

      if (!categoryWords) {
        throw new HttpException(
          errorMessageValidation.isNotFound("category"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK, data: categoryWords };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async update(
    updateCategoryWordDto: UpdateCategoryWordDto,
  ): Promise<typeHttpResponse<CategoryWordEntity>> {
    try {
      const languages = await this.language.find();

      const categoryWordFind: any = await this.categoryWords
        .createQueryBuilder("R")
        .where("R.id = :id", { id: +updateCategoryWordDto.id })
        .leftJoinAndSelect("R.word", "W")
        .getOne();

      if (!categoryWordFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("category"),
          HttpStatus.NOT_FOUND,
        );
      }

      const saveWords = await this.words.findOne({
        where: { id: categoryWordFind.word?.id },
      });

      if (!saveWords) {
        throw new HttpException(
          errorMessageValidation.isNotFound("word"),
          HttpStatus.BAD_REQUEST,
        );
      }

      await this.wordsLanguage.delete({ word: saveWords.id });

      await Promise.all(
        updateCategoryWordDto.languages.map(async (lang) => {
          const newWordsLang = new WordsLanguageEntity();
          newWordsLang.word = saveWords.id;

          if (!languages.find((lan) => lan.id === lang.id)) {
            throw new HttpException(
              errorMessageValidation.isNotFound("language"),
              HttpStatus.BAD_REQUEST,
            );
          }

          if (lang.text.trim() === "") {
            throw new HttpException(
              errorMessageValidation.empty("language"),
              HttpStatus.BAD_REQUEST,
            );
          }

          newWordsLang.language = lang.id;
          newWordsLang.text = lang.text;
          await this.wordsLanguage.save(newWordsLang);
        }),
      );

      return {
        statusCode: HttpStatus.OK,
        data: await this.categoryWords.save(categoryWordFind),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const categoryWords = await this.categoryWords.findOne({ where: { id } });
      if (!categoryWords) {
        throw new HttpException(
          errorMessageValidation.isNotFound("category"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.categoryWords.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
