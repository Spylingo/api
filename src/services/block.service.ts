import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { typeHttpResponse } from "@utils/types";
import { AuthPayload } from "@utils/auth";
import {
  FriendEntity,
  UserEntity,
  BlockEntity,
  RequestFriendEntity,
} from "@entities";
import { errorMessageValidation } from "@utils/constance";
import { DefaultIdDto } from "@utils/class";
import { SocialService } from "services/social.service";
import { findPaginationWithParams } from "@utils/helpers";
import { FindAllBlockUser, FindAllBlock, CreateDto } from "@dto/block";

@Injectable()
export class BlockService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,

    @InjectRepository(BlockEntity)
    private readonly blockRepository: Repository<BlockEntity>,

    private readonly social: SocialService,

    @InjectRepository(FriendEntity)
    private readonly friendRepository: Repository<FriendEntity>,

    @InjectRepository(RequestFriendEntity)
    private readonly requestRepository: Repository<RequestFriendEntity>,
  ) {}

  /** A block ends friendship and pending requests in both directions. */
  private async removeUserRelation(user: number, block: number): Promise<void> {
    await this.requestRepository.query(
      `DELETE FROM request_friend_entity
        WHERE ("user" = $1 AND "requestUser" = $2)
           OR ("user" = $2 AND "requestUser" = $1)`,
      [user, block],
    );
    await this.friendRepository.query(
      `DELETE FROM friend_entity
        WHERE ("user" = $1 AND "friend" = $2)
           OR ("user" = $2 AND "friend" = $1)`,
      [user, block],
    );
    // the blocked user is not told about the block itself, only that the ties are gone
    this.social.toUser(block, "friend:removed", { userId: user });
    this.social.toUser(block, "friend:request-removed", { userId: user });
  }

  async createUser(
    dto: DefaultIdDto,
    token: AuthPayload,
  ): Promise<typeHttpResponse<null>> {
    try {
      const user = token;

      const userFind = await this.userRepository.findOne({
        where: { id: user?.sub?.id },
      });

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const blockUser = await this.userRepository.findOne({
        where: { id: dto.id },
      });

      if (!blockUser) {
        throw new HttpException(
          errorMessageValidation.isNotFound("block"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.removeUserRelation(userFind.id, blockUser.id);

      const blockFind = await this.blockRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.block = :block", { block: blockUser.id })
        .getOne();

      if (blockFind) {
        throw new HttpException(
          errorMessageValidation.isAlready("block"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newBlock = new BlockEntity();
      newBlock.user = userFind.id;
      newBlock.block = blockUser.id;
      await this.blockRepository.save(newBlock);

      return {
        statusCode: HttpStatus.CREATED,
        data: null,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async create(dto: CreateDto): Promise<typeHttpResponse<null>> {
    try {
      const userFind = await this.userRepository.findOne({
        where: { id: dto.user },
      });

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const blockUser = await this.userRepository.findOne({
        where: { id: dto.block },
      });

      if (!blockUser) {
        throw new HttpException(
          errorMessageValidation.isNotFound("block"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.removeUserRelation(userFind.id, blockUser.id);

      const blockFind = await this.blockRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.block = :block", { block: blockUser.id })
        .getOne();

      if (blockFind) {
        throw new HttpException(
          errorMessageValidation.isAlready("block"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newBlock = new BlockEntity();
      newBlock.user = userFind.id;
      newBlock.block = blockUser.id;
      await this.blockRepository.save(newBlock);

      return {
        statusCode: HttpStatus.CREATED,
        data: null,
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async removeUser(
    { id }: DefaultIdDto,
    token: AuthPayload,
  ): Promise<typeHttpResponse<null>> {
    try {
      const userToken = token;

      const userFind = await this.userRepository.findOne({
        where: { id: userToken.sub.id },
      });

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const blockFind = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id })
        .getOne();

      if (!blockFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("block"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (blockFind.id === userFind.id) {
        throw new HttpException(
          errorMessageValidation.incorrect("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const block = await this.blockRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.block = :block", { block: blockFind.id })
        .getOne();

      if (!block) {
        throw new HttpException(
          errorMessageValidation.isNotFound("block"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.blockRepository.delete({ id: block.id });

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const block = await this.blockRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id })
        .getOne();

      if (!block) {
        throw new HttpException(
          errorMessageValidation.isNotFound("block"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.blockRepository.delete({ id: block.id });

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAllUser(
    params: FindAllBlockUser,
    token: AuthPayload,
  ): Promise<
    typeHttpResponse<{ list: Omit<FriendEntity, "user">[]; pages: number }>
  > {
    try {
      const user = token;

      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "block": {
            return "B.id";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.blockRepository,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          where: {
            match: "R.user = :id",
            like: { id: user?.sub?.id },
          },
          relations: [
            { join: "R.block", select: "B" },
            { join: "B.avatar", select: "BA" },
            { join: "R.user", select: "U" },
            { join: "U.avatar", select: "UA" },
          ],
          integerLike: ["R.id", "B.id"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list: any = data.list.map((block: any) => {
        return {
          id: block.id,
          createdAt: block.createdAt,
          block: {
            id: block.block.id,
            username: block.block.username,
            avatar: block.block.avatar,
            color: block.block.color,
            status: block.block.status,
            scores: block.block.scores,
            wins: block.block.wins,
            lose: block.block.lose,
            createdAt: block.block.createdAt,
          },
        };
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

  async findAll(
    params: FindAllBlock,
  ): Promise<typeHttpResponse<{ list: FriendEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "user": {
            return "U.id";
          }
          case "block": {
            return "B.id";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.blockRepository,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            { join: "R.block", select: "B" },
            { join: "R.user", select: "U" },
          ],
          integerLike: ["R.id", "B.id", "U.id"],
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
        return {
          ...request,
          block: request.block.id,
          user: request.user.id,
        };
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
}
