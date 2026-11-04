import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Brackets, Repository } from "typeorm";

import { typeHttpResponse } from "@utils/types";
import {
  CategoryListWordsEntity,
  CategoryWordEntity,
  LanguageEntity,
  RoomWordsEntity,
  UserEntity,
  WordsEntity,
  WordsLanguageEntity,
} from "@entities";
import {
  CreateWordDto,
  UpdateWordDto,
  FindAllWordDto,
  WordsTypesDto,
} from "@dto/words";
import { findPaginationWithParams } from "@utils/helpers";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";
import { FindTranslateWordDto } from "@dto/words/findTranslate-word.dto";
import { ChartTypesUserDto } from "@dto/user";

@Injectable()
export class WordsService {
  constructor(
    @InjectRepository(WordsEntity)
    private readonly words: Repository<WordsEntity>,
    @InjectRepository(WordsLanguageEntity)
    private readonly wordsLanguage: Repository<WordsLanguageEntity>,
    @InjectRepository(CategoryListWordsEntity)
    private readonly categoryListWords: Repository<CategoryListWordsEntity>,
    @InjectRepository(CategoryWordEntity)
    private readonly category: Repository<CategoryWordEntity>,
    @InjectRepository(LanguageEntity)
    private readonly language: Repository<LanguageEntity>,
    @InjectRepository(RoomWordsEntity)
    private readonly roomWords: Repository<RoomWordsEntity>,
  ) {}

  async create(createWordDto: CreateWordDto): Promise<typeHttpResponse<null>> {
    try {
      const languages = await this.language.find();
      const categories = await this.category.find();

      if (createWordDto.languages.length !== languages.length) {
        throw new HttpException(
          errorMessageValidation.incorrect("languages"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (createWordDto.lang && createWordDto.categories.length !== 0) {
        throw new HttpException(
          errorMessageValidation.mustEmpty("categories"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (!createWordDto.lang && createWordDto.identifier) {
        throw new HttpException(
          errorMessageValidation.mustEmpty("identifier"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (
        (!createWordDto.lang && createWordDto.categories?.length === 0) ||
        !createWordDto.categories
      ) {
        throw new HttpException(
          errorMessageValidation.empty("category"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (createWordDto.lang && !createWordDto.identifier) {
        throw new HttpException(
          errorMessageValidation.empty("category"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (createWordDto.lang && createWordDto.identifier) {
        const identifierFind = await this.words
          .createQueryBuilder("W")
          .where("W.identifier = :key", { key: createWordDto.identifier })
          .getOne();

        if (identifierFind) {
          throw new HttpException(
            errorMessageValidation.isAlready("identifier"),
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      let checkWord = false;

      await Promise.all(
        createWordDto.languages.map(async (lang) => {
          const findWord = await this.wordsLanguage
            .createQueryBuilder("R")
            .where("R.text LIKE :text", { text: lang.text.trim() })
            .getOne();

          if (findWord) {
            checkWord = true;
          }
        }),
      );

      if (checkWord) {
        throw new HttpException(
          errorMessageValidation.isAlready("word"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newWords = new WordsEntity();
      newWords.lang = createWordDto.lang;
      newWords.identifier = createWordDto.identifier ?? "";
      const saveWords = await this.words.save(newWords);

      await Promise.all(
        createWordDto.languages.map(async (lang) => {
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

      if (!createWordDto.identifier && !createWordDto.lang) {
        await Promise.all(
          createWordDto.categories.map(async (category) => {
            const newCategoryList = new CategoryListWordsEntity();
            newCategoryList.word = saveWords.id;
            if (!categories.find((cat) => cat.id === category)) {
              throw new HttpException(
                errorMessageValidation.isNotFound("category"),
                HttpStatus.NOT_FOUND,
              );
            }
            newCategoryList.category = category;
            await this.categoryListWords.save(newCategoryList);
          }),
        );
      }

      return {
        statusCode: HttpStatus.CREATED,
        data: null,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAll(
    params: FindAllWordDto,
  ): Promise<typeHttpResponse<{ list: any; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "languages": {
            return "L.text";
          }
          case "identifier": {
            return "R.identifier";
          }
          case "categories": {
            return "WL.text";
          }
          default: {
            return "R.id";
          }
        }
      };

      const data = await findPaginationWithParams(
        this.words,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            {
              join: "R.languages",
              select: "L",
            },
            {
              select: "C",
              join: "R.categories",
            },
            {
              select: "CL",
              join: "C.category",
            },
            {
              select: "W",
              join: "CL.word",
            },
            {
              select: "WL",
              join: "W.languages",
            },
            {
              select: "WLL",
              join: "WL.language",
            },
            {
              select: "LL",
              join: "L.language",
            },
          ],
          integerLike: ["R.id", "R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list = await Promise.all(
        data.list.map(async (word: any) => {
          if (params.likeBy === "languages") {
            word.languages = await this.wordsLanguage
              .createQueryBuilder("W")
              .where("W.word = :word", { word: word.id })
              .leftJoinAndSelect("W.language", "L")
              .getMany();
          }
          if (params.likeBy === "categories") {
            word.categories = await Promise.all(
              word.categories.map(async (cat) => {
                cat.category.word.languages = await this.wordsLanguage
                  .createQueryBuilder("W")
                  .where("W.word = :word", { word: cat.category.word.id })
                  .leftJoinAndSelect("W.language", "L")
                  .getMany();
                return cat;
              }),
            );
          }

          return word;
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

  async findTranslate(
    params: FindTranslateWordDto,
  ): Promise<typeHttpResponse<{ list: any; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "languages": {
            return "L.word";
          }
          case "identifier": {
            return "R.identifier";
          }
          default: {
            return "R.id";
          }
        }
      };

      const data = await findPaginationWithParams(
        this.words,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            {
              join: "R.languages",
              select: "L",
            },
          ],
          integerLike: ["R.id"],
          dateLike: ["R.createdAt"],
          where: { match: "R.lang = :param", like: { param: true } },
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list = await Promise.all(
        data.list.map(async (word: any) => {
          if (params.likeBy === "languages") {
            word.languages = await this.wordsLanguage
              .createQueryBuilder("W")
              .where("W.word = :word", { word: word.id })
              .getMany();
          }
          return word;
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

  async update(
    updateWordDto: UpdateWordDto,
  ): Promise<typeHttpResponse<WordsEntity>> {
    try {
      const languages = await this.language.find();
      const categories = await this.category.find();

      if (updateWordDto.languages.length !== languages.length) {
        throw new HttpException(
          errorMessageValidation.incorrect("languages"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (updateWordDto.lang && updateWordDto.categories.length !== 0) {
        throw new HttpException(
          errorMessageValidation.mustEmpty("categories"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (!updateWordDto.lang && updateWordDto.identifier) {
        throw new HttpException(
          errorMessageValidation.mustEmpty("identifier"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (
        (!updateWordDto.lang && updateWordDto.categories?.length === 0) ||
        !updateWordDto.categories
      ) {
        throw new HttpException(
          errorMessageValidation.empty("category"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (updateWordDto.lang && !updateWordDto.identifier) {
        throw new HttpException(
          errorMessageValidation.empty("category"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const saveWords = await this.words.findOne({
        where: { id: updateWordDto.id },
      });

      if (!saveWords) {
        throw new HttpException(
          errorMessageValidation.isNotFound("word"),
          HttpStatus.BAD_REQUEST,
        );
      }

      await this.wordsLanguage.delete({ word: updateWordDto.id });

      if (updateWordDto.lang && updateWordDto.identifier) {
        const identifierFind = await this.words
          .createQueryBuilder("W")
          .where("W.identifier = :key", { key: updateWordDto.identifier })
          .getOne();

        if (identifierFind && identifierFind.id !== updateWordDto.id) {
          throw new HttpException(
            errorMessageValidation.isAlready("identifier"),
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      let checkWord = false;

      await Promise.all(
        updateWordDto.languages.map(async (lang) => {
          const findWord = await this.wordsLanguage
            .createQueryBuilder("R")
            .where("R.text LIKE :text", { text: lang.text.trim() })
            .getOne();

          if (findWord) {
            checkWord = true;
          }
        }),
      );

      if (checkWord) {
        throw new HttpException(
          errorMessageValidation.isAlready("word"),
          HttpStatus.BAD_REQUEST,
        );
      }

      await Promise.all(
        updateWordDto.languages.map(async (lang) => {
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

      if (updateWordDto.categories) {
        await this.categoryListWords.delete({ word: updateWordDto.id });
        await Promise.all(
          updateWordDto.categories?.map(async (category) => {
            const newCategoryList = new CategoryListWordsEntity();
            newCategoryList.word = saveWords.id;
            if (!categories.find((cat) => cat.id === category)) {
              throw new HttpException(
                errorMessageValidation.isNotFound("category"),
                HttpStatus.NOT_FOUND,
              );
            }

            newCategoryList.category = category;
            await this.categoryListWords.save(newCategoryList);
          }),
        );
      }

      saveWords.identifier = updateWordDto.identifier ?? null;
      saveWords.lang = updateWordDto.lang;
      await this.words.save(saveWords);

      return {
        statusCode: HttpStatus.OK,
        data: null,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async chartWords({
    year,
    month,
  }: WordsTypesDto): Promise<
    typeHttpResponse<Array<{ category: number; words: number }>>
  > {
    try {
      const categories = await this.category.find();

      // Получаем количество слов для определенного года и месяца
      const wordCounts = await this.categoryListWords
        .createQueryBuilder("cat_list")
        .leftJoin("cat_list.word", "word") // Присоединяем таблицу слов
        .select("cat_list.category", "categoryId")
        .addSelect("COUNT(word.id)", "wordCount")
        .where("EXTRACT(YEAR FROM word.createdAt) = :year", { year })
        .andWhere("EXTRACT(MONTH FROM word.createdAt) = :month", { month })
        .groupBy("cat_list.category")
        .getRawMany();

      // Создаем результативный массив
      const result = categories.map((category) => {
        const found = wordCounts.find((wc) => wc.categoryId === category.id);
        return {
          categoryId: category.id,
          wordCount: found ? Number(found.wordCount) : 0, // Если слов не найдено, устанавливаем 0
        };
      });

      return {
        statusCode: HttpStatus.OK,
        data: result.map((row) => ({
          category: row.categoryId,
          words: row.wordCount,
        })),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const words = await this.words.findOne({ where: { id } });
      if (!words) {
        throw new HttpException(
          errorMessageValidation.isNotFound("words"),
          HttpStatus.NOT_FOUND,
        );
      }
      const roomWordF = await this.roomWords.findOne({
        where: { words: words.id },
      });
      if (roomWordF) {
        throw new HttpException(
          errorMessageValidation.isUsed("room words"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.words.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
