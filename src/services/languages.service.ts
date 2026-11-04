import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { typeHttpResponse } from "@utils/types";
import { LanguageEntity, RequestFriendEntity } from "@entities";
import {
  CreateLanguageDto,
  UpdateLanguageDto,
  FindAllLanguagesDto,
} from "@dto/languages";
import { findPaginationWithParams } from "@utils/helpers";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Injectable()
export class LanguagesService {
  constructor(
    @InjectRepository(LanguageEntity)
    private readonly languages: Repository<LanguageEntity>,
  ) {}

  async create(
    createLanguageDto: CreateLanguageDto,
  ): Promise<typeHttpResponse<LanguageEntity>> {
    try {
      const language = new LanguageEntity();

      language.language = createLanguageDto.language;
      language.lang = createLanguageDto.lang;
      language.show = createLanguageDto.show;

      return {
        statusCode: HttpStatus.CREATED,
        data: await this.languages.save(language),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAll(
    params: FindAllLanguagesDto,
  ): Promise<typeHttpResponse<{ list: LanguageEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "lang": {
            return "R.lang";
          }
          case "show": {
            return "R.show";
          }
          case "language": {
            return "R.language";
          }
          default: {
            return "R.id";
          }
        }
      };

      const data = await findPaginationWithParams(
        this.languages,
        {
          ...params,
          sortBy: getBy(params.sortBy),
          likeBy: getBy(params.likeBy),
        },
        {
          integerLike: ["R.id", "R.show", "R.lang"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      return {
        statusCode: HttpStatus.OK,
        data,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAble(): Promise<typeHttpResponse<LanguageEntity[]>> {
    try {
      return {
        statusCode: HttpStatus.OK,
        data: await this.languages.find({ where: { show: true } }),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findOne(id: number): Promise<typeHttpResponse<LanguageEntity>> {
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

      const language = await this.languages.findOne({ where: { id } });
      if (!language) {
        throw new HttpException(
          errorMessageValidation.isNotFound("language"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK, data: language };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async update(
    updateLanguageDto: UpdateLanguageDto,
  ): Promise<typeHttpResponse<LanguageEntity>> {
    try {
      const languageFind = await this.languages.findOne({
        where: { id: updateLanguageDto?.id },
      });

      if (!languageFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("language"),
          HttpStatus.NOT_FOUND,
        );
      }

      languageFind.language =
        updateLanguageDto.language ?? languageFind.language;
      languageFind.lang = updateLanguageDto.lang ?? languageFind.lang;
      languageFind.show = updateLanguageDto.show ?? languageFind.show;

      return {
        statusCode: HttpStatus.OK,
        data: await this.languages.save(languageFind),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const language = await this.languages.findOne({ where: { id } });
      if (!language) {
        throw new HttpException(
          errorMessageValidation.isNotFound("language"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.languages.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
