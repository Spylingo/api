import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { typeHttpResponse } from "@utils/types";
import { TypeUserEntity, UserEntity } from "@entities";
import {
  CreateTypeUserDto,
  UpdateTypeUserDto,
  FindAllTypeUserDto,
} from "@dto/type-user";
import { findPaginationWithParams } from "@utils/helpers";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Injectable()
export class TypeUserService {
  constructor(
    @InjectRepository(TypeUserEntity)
    private readonly typeUser: Repository<TypeUserEntity>,

    @InjectRepository(UserEntity)
    private readonly user: Repository<UserEntity>,
  ) {}

  async create(
    createTypeUserDto: CreateTypeUserDto,
  ): Promise<typeHttpResponse<TypeUserEntity>> {
    try {
      const newTypeUser = new TypeUserEntity();

      newTypeUser.type = createTypeUserDto.type;
      newTypeUser.level = createTypeUserDto.level;

      return {
        statusCode: HttpStatus.CREATED,
        data: await this.typeUser.save(newTypeUser),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAll(
    params: FindAllTypeUserDto,
  ): Promise<typeHttpResponse<{ list: TypeUserEntity[]; pages: number }>> {
    try {
      const data = await findPaginationWithParams(
        this.typeUser,
        {
          ...params,
          likeBy: params.likeBy ? `R.${params.likeBy}` : undefined,
          sortBy: params.sortBy ? `R.${params.sortBy}` : undefined,
        },
        {
          integerLike: ["R.id", "R.level"],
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

  async findOne(id: number): Promise<typeHttpResponse<TypeUserEntity>> {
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

      const typeUser = await this.typeUser.findOne({ where: { id } });
      if (!typeUser) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK, data: typeUser };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async update(
    updateTypeUserDto: UpdateTypeUserDto,
  ): Promise<typeHttpResponse<TypeUserEntity>> {
    try {
      const typeUserFind = await this.typeUser.findOne({
        where: { id: updateTypeUserDto?.id },
      });

      if (!typeUserFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      typeUserFind.type = updateTypeUserDto.type;
      typeUserFind.level = updateTypeUserDto.level;

      return {
        statusCode: HttpStatus.OK,
        data: await this.typeUser.save(typeUserFind),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const typeUser = await this.typeUser.findOne({ where: { id } });
      if (!typeUser) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const usersFind = await this.user.findOne({
        where: { type: { id } },
      });

      if (usersFind) {
        throw new HttpException(
          errorMessageValidation.isUsed("users"),
          HttpStatus.CONFLICT,
        );
      }

      await this.typeUser.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
