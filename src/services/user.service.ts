import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { Repository } from "typeorm";
import { InjectRepository } from "@nestjs/typeorm";
import { hash } from "bcrypt";

import { typeHttpResponse } from "@utils/types";
import { TypeUserEntity, UserEntity } from "@entities";
import {
  ChartRegistrationUserDto,
  ChartTypesUserDto,
  CreateUserDto,
  FindAllUserDto,
  UpdateUserDto,
} from "@dto/user";
import { findPaginationWithParams } from "@utils/helpers";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";
import { ImagesService } from "services/images.service";

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(TypeUserEntity)
    private readonly typeUserRepository: Repository<TypeUserEntity>,

    private imagesService: ImagesService,
  ) {}

  async create(
    createUserDto: CreateUserDto,
  ): Promise<typeHttpResponse<UserEntity>> {
    try {
      const findUser = await this.userRepository.findOne({
        where: { username: createUserDto.username },
      });

      if (findUser) {
        throw new HttpException(
          errorMessageValidation.isAlready("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const findUserStatus = await this.typeUserRepository.findOne({
        where: { id: createUserDto.type },
      });

      if (!findUserStatus) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const newUser = new UserEntity();

      Object.assign(newUser, createUserDto);

      newUser.password = await hash(newUser.password, 10);

      const data = await this.userRepository.save(newUser);

      return {
        statusCode: HttpStatus.CREATED,
        data,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAll(
    params: FindAllUserDto,
  ): Promise<typeHttpResponse<{ list: UserEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "type": {
            return "T.type";
          }
          case "color": {
            return "R.color";
          }
          case "username": {
            return "R.username";
          }
          case "scores": {
            return "R.scores";
          }
          case "wins": {
            return "R.wins";
          }
          case "lose": {
            return "R.lose";
          }
          default: {
            return "R.id";
          }
        }
      };

      const data = await findPaginationWithParams(
        this.userRepository,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.likeBy),
        },
        {
          relations: [
            { join: "R.type", select: "T" },
            { join: "R.avatar", select: "A" },
          ],
          integerLike: ["R.id", "R.lose", "R.wins", "R.scores"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      data.list.forEach((user) => {
        user.password = "∗∗∗∗∗∗∗∗∗∗∗";
        return user;
      });

      return {
        statusCode: HttpStatus.OK,
        data,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async chartRegistrationUsers(
    params: ChartRegistrationUserDto,
  ): Promise<
    typeHttpResponse<{ month: number; users: number; year: number }[]>
  > {
    try {
      const data = Array.from({ length: 12 }, (_, i) => ({
        month: i,
        year: +params.year,
        users: 0,
      }));

      const result = await this.userRepository
        .createQueryBuilder("user")
        .select(`TO_CHAR(user.createdAt, 'MM')`, "month")
        .addSelect("COUNT(*)", "userCount")
        .where(`EXTRACT(YEAR FROM user.createdAt) = :year`, {
          year: params.year,
        })
        .groupBy(`TO_CHAR(user.createdAt, 'MM')`)
        .orderBy("month", "ASC")
        .getRawMany();

      // Обновляем массив месяцев с результатами запроса
      result.forEach((row) => {
        const monthIndex = parseInt(row.month, 10) - 1;
        if (monthIndex >= 0 && monthIndex < 12) {
          data[monthIndex].users = parseInt(row.userCount, 10);
        }
      });

      return {
        statusCode: HttpStatus.OK,
        data,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async typesUsers({
    year,
    month,
  }: ChartTypesUserDto): Promise<
    typeHttpResponse<Array<{ type: string; users: number }>>
  > {
    try {
      const result = await this.typeUserRepository
        .createQueryBuilder("typeUser")
        .leftJoin(
          UserEntity,
          "user",
          "user.type = typeUser.id AND EXTRACT(YEAR FROM user.createdAt) = :year AND EXTRACT(MONTH FROM user.createdAt) = :month",
          {
            year,
            month,
          },
        )
        .select("typeUser.type", "type")
        .addSelect("COUNT(user.id)", "users")
        .groupBy("typeUser.id")
        .getRawMany();

      const data = result.map((row) => ({
        type: row.type,
        users: parseInt(row.users, 10) || 0,
      }));

      return {
        statusCode: HttpStatus.OK,
        data,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findOne(id: number): Promise<typeHttpResponse<UserEntity>> {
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

      const user = await this.userRepository.findOne({
        where: { id },
      });

      if (!user) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK, data: user };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async update(
    updateUpdateUserDto: UpdateUserDto,
  ): Promise<typeHttpResponse<UserEntity>> {
    try {
      const userFind = await this.userRepository.findOne({
        where: { id: updateUpdateUserDto.id },
      });

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (typeof updateUpdateUserDto?.username === "string") {
        const findUser = await this.userRepository.findOne({
          where: { username: updateUpdateUserDto.username },
        });

        if (findUser && findUser.username !== userFind.username) {
          throw new HttpException(
            errorMessageValidation.isAlready("user"),
            HttpStatus.NOT_FOUND,
          );
        }
      }

      if (typeof updateUpdateUserDto?.type === "number") {
        const findUserStatus = await this.typeUserRepository.findOne({
          where: { id: updateUpdateUserDto.type },
        });

        if (!findUserStatus) {
          throw new HttpException(
            errorMessageValidation.isNotFound("type user"),
            HttpStatus.NOT_FOUND,
          );
        }
      }

      userFind.username = updateUpdateUserDto?.username ?? userFind.username;
      userFind.password =
        typeof updateUpdateUserDto?.password === "string"
          ? await hash(updateUpdateUserDto.password, 10)
          : userFind.password;
      userFind.color = updateUpdateUserDto?.color ?? userFind.color;
      userFind.lose = updateUpdateUserDto?.lose ?? userFind.lose;
      userFind.wins = updateUpdateUserDto?.wins ?? userFind.wins;
      userFind.type = (updateUpdateUserDto?.type as any) ?? userFind.type.id;
      userFind.status = updateUpdateUserDto?.status ?? userFind.status;
      userFind.scores = updateUpdateUserDto?.scores ?? userFind.scores;
      userFind.dateRecover =
        updateUpdateUserDto?.dateRecover ?? userFind.dateRecover;

      return {
        statusCode: HttpStatus.OK,
        data: await this.userRepository.save(userFind),
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const userFind = await this.userRepository
        .createQueryBuilder("R")
        .leftJoinAndSelect("R.type", "T")
        .leftJoinAndSelect("R.avatar", "A")
        .where("R.id = :id", { id })
        .getOne();

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (userFind.type.type === "admin") {
        throw new HttpException(
          errorMessageValidation.incorrect("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.imagesService.deleteAdmin(userFind.id);

      await this.userRepository.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
