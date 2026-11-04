import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import {
  FindAllRequestFriends,
  FindAllRequestFriendsUser,
} from "@dto/request-friend";
import { DefaultIdDto } from "@utils/class";
import { errorMessageValidation } from "@utils/constance/errors";
import {
  BlockEntity,
  FriendEntity,
  RequestFriendEntity,
  RoomEntity,
  UserEntity,
} from "@entities";
import { typeHttpResponse } from "@utils/types";
import { AuthPayload } from "@utils/auth";
import { SocialService } from "services/social.service";
import { findPaginationWithParams } from "@utils/helpers";
import { CreateRequestFriendDto } from "@dto/request-friend/create-requestFriend.dto";

@Injectable()
export class RequestFriendService {
  constructor(
    @InjectRepository(RequestFriendEntity)
    private readonly requestFriendRepository: Repository<RequestFriendEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(FriendEntity)
    private readonly friendRepository: Repository<FriendEntity>,
    @InjectRepository(BlockEntity)
    private readonly blockRepository: Repository<BlockEntity>,
    private readonly social: SocialService,
  ) {}

  private checkBlock(user: number, block: number): Promise<boolean> {
    return this.social.isBlockedBetween(user, block);
  }

  async create(body: CreateRequestFriendDto): Promise<typeHttpResponse<null>> {
    try {
      const userFind = await this.userRepository.findOne({
        where: { id: body.user },
      });

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const friendFind = await this.userRepository.findOne({
        where: { id: body.request },
      });

      if (!friendFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (userFind.id == friendFind.id) {
        throw new HttpException(
          errorMessageValidation.incorrect("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const checkBlocked = await this.checkBlock(userFind.id, friendFind.id);

      if (checkBlocked) {
        throw new HttpException(
          errorMessageValidation.blocked("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const findRequest = await this.requestFriendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.requestUser = :request", { request: friendFind.id })
        .getOne();

      if (findRequest) {
        throw new HttpException(
          errorMessageValidation.isAlready("request friend"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const findFriend = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.friend = :request", { request: friendFind.id })
        .getOne();

      if (findFriend) {
        throw new HttpException(
          errorMessageValidation.isAlready("friend"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newRequestFriend = new RequestFriendEntity();
      newRequestFriend.user = body.user;
      newRequestFriend.requestUser = body.request;
      const saved = await this.requestFriendRepository.save(newRequestFriend);

      this.social.toUser(friendFind.id, "friend:request", {
        id: saved.id,
        from: await this.social.card(userFind.id),
      });

      return { statusCode: HttpStatus.CREATED, data: null };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async createUser(
    body: DefaultIdDto,
    token: AuthPayload,
  ): Promise<typeHttpResponse<null>> {
    try {
      const user = token;

      const userFind = await this.userRepository
        .createQueryBuilder("U")
        .where(`U.id = :userId`, { userId: user.sub.id })
        .getOne();

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const friendFind = await this.userRepository.findOne({
        where: { id: body.id },
      });

      if (!friendFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("request friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (userFind.id == friendFind.id) {
        throw new HttpException(
          errorMessageValidation.incorrect("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const checkBlocked = await this.checkBlock(userFind.id, friendFind.id);

      if (checkBlocked) {
        throw new HttpException(
          errorMessageValidation.blocked("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const findRequest = await this.requestFriendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.requestUser = :request", { request: friendFind.id })
        .getOne();

      if (findRequest) {
        throw new HttpException(
          errorMessageValidation.isAlready("request friend"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const findFriend = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.friend = :request", { request: friendFind.id })
        .getOne();

      if (findFriend) {
        throw new HttpException(
          errorMessageValidation.isAlready("friend"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newRequestFriend = new RequestFriendEntity();
      newRequestFriend.user = userFind.id;
      newRequestFriend.requestUser = friendFind.id;
      const saved = await this.requestFriendRepository.save(newRequestFriend);

      this.social.toUser(friendFind.id, "friend:request", {
        id: saved.id,
        from: await this.social.card(userFind.id),
      });

      return { statusCode: HttpStatus.CREATED, data: null };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAll(
    params: FindAllRequestFriends,
  ): Promise<typeHttpResponse<{ list: RequestFriendEntity[]; pages: number }>> {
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
          case "request": {
            return "RU.id";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.requestFriendRepository,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            { join: "R.requestUser", select: "RU" },
            { join: "RU.avatar", select: "RUA" },
            { join: "R.user", select: "U" },
            { join: "U.avatar", select: "UA" },
          ],
          integerLike: ["R.id", "RU.id", "U.id"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list: any = data.list.map((request: any) => {
        return {
          id: request.id,
          createdAt: request.createdAt,
          request: request.requestUser.id,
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

  async findAllUser(
    params: FindAllRequestFriendsUser,
    token: AuthPayload,
  ): Promise<typeHttpResponse<{ list: RequestFriendEntity[]; pages: number }>> {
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
          case "request": {
            return "RU.id";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.requestFriendRepository,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            { join: "R.requestUser", select: "RU" },
            { join: "RU.avatar", select: "RUA" },
            { join: "R.user", select: "U" },
            { join: "U.avatar", select: "UA" },
          ],
          where: {
            match: "R.requestUser.id = :id",
            like: { id: user?.sub?.id },
          },
          integerLike: ["R.id", "RU.id"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const list: any = data.list.map((request: any) => {
        return {
          id: request.id,
          createdAt: request.createdAt,
          user: {
            id: request.user.id,
            username: request.user.username,
            avatar: request.user.avatar,
            color: request.user.color,
            status: request.user.status,
            scores: request.user.scores,
            wins: request.user.wins,
            lose: request.user.lose,
            createdAt: request.user.createdAt,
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

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const requestFriend = await this.requestFriendRepository.findOne({
        where: { id },
      });

      if (!requestFriend) {
        throw new HttpException(
          errorMessageValidation.isNotFound("request friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.requestFriendRepository.delete({ id: requestFriend.id });

      return { statusCode: HttpStatus.OK };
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
      const user = token;

      const requestFriend: any = await this.requestFriendRepository.findOne({
        where: { id },
        relations: ["requestUser", "user"],
      });

      if (!requestFriend) {
        throw new HttpException(
          errorMessageValidation.isNotFound("request friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      const isReceiver = requestFriend.requestUser?.id === user?.sub?.id;
      const isSender = requestFriend.user?.id === user?.sub?.id;
      if (!isReceiver && !isSender) {
        throw new HttpException(
          errorMessageValidation.isNotFound("request friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      await this.requestFriendRepository.delete({ id: requestFriend.id });

      // the other side learns that the request is gone (declined or cancelled)
      const otherId = isReceiver
        ? requestFriend.user?.id
        : requestFriend.requestUser?.id;
      if (otherId) {
        this.social.toUser(otherId, "friend:request-removed", {
          id: requestFriend.id,
          userId: user?.sub?.id,
          declined: isReceiver,
        });
      }

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
