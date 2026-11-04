import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { v4 as uuid } from "uuid";
import { Repository } from "typeorm";
import * as fs from "fs";
import * as path from "path";

import { typeHttpResponse } from "@utils/types";
import { AuthPayload } from "@utils/auth";
import { ImagesEntity, UserEntity } from "@entities";
import { errorMessageValidation } from "@utils/constance/errors";

@Injectable()
export class ImagesService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,

    @InjectRepository(ImagesEntity)
    private readonly imagesRepository: Repository<ImagesEntity>,
  ) {}

  async update(
    token: AuthPayload,
    file: Express.Multer.File,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const userToken = token;

      const user = await this.userRepository.findOneBy({
        id: userToken?.sub.id,
      });

      if (!user) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (!file) {
        throw new HttpException(
          errorMessageValidation.incorrect("file"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
        throw new HttpException(
          errorMessageValidation.imageUserSize,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (!file.originalname.match(/\.(jpg|jpeg|png|webp)$/)) {
        throw new HttpException(
          errorMessageValidation.imageUserType,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (user.avatar) {
        const fullPath = path.join(
          __dirname,
          `../../images/${user.avatar.path}`,
        );
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
        const idImage = user.avatar.id;
        user.avatar = null;
        await this.userRepository.save(user);
        await this.imagesRepository.delete(idImage);
      } else {
        const folderName = "./images";
        fs.stat(folderName, (err) => {
          if (err) {
            if (err.code === "ENOENT") {
              fs.mkdirSync(folderName, { recursive: true });
            }
          }
        });
      }

      const uniqueFileName = uuid() + path.extname(file.originalname);
      const filePath = `./images/${uniqueFileName}`;

      fs.writeFileSync(filePath, file.buffer);

      user.avatar = await this.imagesRepository.save({ path: uniqueFileName });

      await this.userRepository.save(user);
      delete user.password;


      return {
        statusCode: HttpStatus.OK,
        data: { user },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async delete(
    token: AuthPayload,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const userToken = token;

      const user = await this.userRepository.findOneBy({
        id: userToken?.sub?.id,
      });

      if (!user) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (!user.avatar) {
        throw new HttpException(
          errorMessageValidation.isNotFound("avatar"),
          HttpStatus.NOT_FOUND,
        );
      }

      const fullPath = path.join(__dirname, `../../images/${user.avatar.path}`);

      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      const idImage = user.avatar.id;

      user.avatar = null;

      await this.userRepository.save(user);
      await this.imagesRepository.delete(idImage);

      delete user.password;


      return {
        statusCode: HttpStatus.OK,
        data: { user },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
  async updateAdmin({
    id,
    file,
  }: {
    id?: number;
    file: Express.Multer.File;
  }): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      if (typeof id !== "number") {
        throw new HttpException(
          errorMessageValidation.incorrect("id"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const user = await this.userRepository.findOneBy({
        id,
      });

      if (!user) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (!file) {
        throw new HttpException(
          errorMessageValidation.incorrect("file"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
        throw new HttpException(
          errorMessageValidation.imageUserSize,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (!file.originalname.match(/\.(jpg|jpeg|png|webp)$/)) {
        throw new HttpException(
          errorMessageValidation.imageUserType,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (user.avatar) {
        const fullPath = path.join(
          __dirname,
          `../../images/${user.avatar.path}`,
        );
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
        const idImage = user.avatar.id;
        user.avatar = null;
        await this.userRepository.save(user);
        await this.imagesRepository.delete(idImage);
      } else {
        const folderName = "./images";
        fs.stat(folderName, (err) => {
          if (err) {
            if (err.code === "ENOENT") {
              fs.mkdirSync(folderName, { recursive: true });
            }
          }
        });
      }

      const uniqueFileName = uuid() + path.extname(file.originalname);
      const filePath = `./images/${uniqueFileName}`;

      fs.writeFileSync(filePath, file.buffer);

      user.avatar = await this.imagesRepository.save({ path: uniqueFileName });

      await this.userRepository.save(user);
      delete user.password;


      return {
        statusCode: HttpStatus.OK,
        data: { user },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async deleteAdmin(
    id?: number,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      if (typeof id !== "number") {
        throw new HttpException(
          errorMessageValidation.incorrect("id"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const user = await this.userRepository.findOneBy({
        id,
      });

      if (!user) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (!user.avatar) {
        throw new HttpException(
          errorMessageValidation.isNotFound("avatar"),
          HttpStatus.NOT_FOUND,
        );
      }

      const fullPath = path.join(__dirname, `../../images/${user.avatar.path}`);

      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      const idImage = user.avatar.id;

      user.avatar = null;

      await this.userRepository.save(user);
      await this.imagesRepository.delete(idImage);

      delete user.password;


      return {
        statusCode: HttpStatus.OK,
        data: { user },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
