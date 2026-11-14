import { HttpException, HttpStatus, Injectable, Optional } from "@nestjs/common";

import { CreateFriendDto, FindAllFriend, FindAllFriendUser } from "@dto/friend";
import { InjectRepository } from "@nestjs/typeorm";
import {
  BlockEntity,
  FriendEntity,
  RequestFriendEntity,
  UserEntity,
} from "@entities";
import { Repository } from "typeorm";
import { DefaultIdDto } from "@utils/class";
import { typeHttpResponse } from "@utils/types";
import { AuthPayload } from "@utils/auth";
import { errorMessageValidation } from "@utils/constance/errors";
import { SocialService } from "services/social.service";
import { EconomyService } from "services/economy.service";
import { findPaginationWithParams } from "@utils/helpers";

@Injectable()
export class FriendService {
  constructor(
    @InjectRepository(RequestFriendEntity)
    private readonly requestFriendRepository: Repository<RequestFriendEntity>,
    @InjectRepository(FriendEntity)
    private readonly friendRepository: Repository<FriendEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(BlockEntity)
    private readonly blockRepository: Repository<BlockEntity>,
    private readonly social: SocialService,
    @Optional() private readonly economy?: EconomyService,
  ) {}

  private checkBlock(user: number, block: number): Promise<boolean> {
    return this.social.isBlockedBetween(user, block);
  }

  async create(body: CreateFriendDto): Promise<typeHttpResponse<null>> {
    try {
      const userFind = await this.userRepository.findOne({
        where: { id: body.user },
      });

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      const friendFind = await this.userRepository.findOne({
        where: { id: body.friend },
      });

      if (!friendFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      const checkBlocked = await this.checkBlock(userFind.id, friendFind.id);

      if (checkBlocked) {
        throw new HttpException(
          errorMessageValidation.blocked("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (body.friend === body.user) {
        throw new HttpException(
          errorMessageValidation.wrong,
          HttpStatus.BAD_REQUEST,
        );
      }

      const findFriend = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.friend = :friend", { friend: friendFind.id })
        .getOne();

      if (findFriend) {
        throw new HttpException(
          errorMessageValidation.isAlready("friend"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const newFriend = new FriendEntity();
      newFriend.user = userFind.id;
      newFriend.friend = friendFind.id;
      await this.friendRepository.save(newFriend);

      return { statusCode: HttpStatus.CREATED, data: null };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async createByUser(
    body: DefaultIdDto,
    token: AuthPayload,
  ): Promise<typeHttpResponse<null>> {
    try {
      const user = token;

      const userFind = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :user", { user: user?.sub?.id })
        .getOne();

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const friendFind = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :user", { user: body.id })
        .getOne();

      if (!friendFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      const findRequest = await this.requestFriendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: friendFind.id })
        .andWhere("R.requestUser = :request", { request: userFind.id })
        .getOne();

      if (!findRequest) {
        throw new HttpException(
          errorMessageValidation.isNotFound("request"),
          HttpStatus.BAD_REQUEST,
        );
      }

      if (friendFind.id === userFind.id) {
        throw new HttpException(
          errorMessageValidation.incorrect("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const findFriend = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.friend = :friend", { friend: friendFind.id })
        .getOne();

      if (findFriend) {
        throw new HttpException(
          errorMessageValidation.isAlready("friend"),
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

      const asideFindRequest = await this.requestFriendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.requestUser = :request", { request: friendFind.id })
        .getOne();

      if (asideFindRequest) {
        await this.requestFriendRepository.delete({ id: asideFindRequest.id });
      }

      await this.requestFriendRepository.delete({ id: findRequest.id });

      const newFriend = new FriendEntity();
      newFriend.user = userFind.id;
      newFriend.friend = friendFind.id;
      await this.friendRepository.save(newFriend);

      const asideNewFriend = new FriendEntity();
      asideNewFriend.user = friendFind.id;
      asideNewFriend.friend = userFind.id;
      await this.friendRepository.save(asideNewFriend);

      const [mine, theirs] = await Promise.all([
        this.social.card(userFind.id),
        this.social.card(friendFind.id),
      ]);
      this.social.toUser(friendFind.id, "friend:added", {
        friend: mine,
        online: true,
      });
      this.social.toUser(userFind.id, "friend:added", {
        friend: theirs,
        online: await this.social.isOnline(friendFind.id),
      });

      return { statusCode: HttpStatus.CREATED, data: null };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async findAllUser(
    params: FindAllFriendUser,
    token: AuthPayload,
  ): Promise<typeHttpResponse<{ list: FriendEntity[]; pages: number }>> {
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
          case "friend": {
            return "F.id";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.friendRepository,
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
            { join: "R.friend", select: "F" },
            { join: "F.avatar", select: "AF" },
          ],
          integerLike: ["R.id", "F.id"],
          dateLike: ["R.createdAt"],
        },
      );

      if (data.list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      const supporters =
        (await this.economy?.supportersAmong(
          data.list.map((request: any) => request.friend.id),
        )) ?? new Set<number>();

      const list: any = data.list.map((request: any) => {
        return {
          id: request.id,
          createdAt: request.createdAt,
          friend: {
            id: request.friend.id,
            username: request.friend.username,
            avatar: request.friend.avatar,
            color: request.friend.color,
            status: request.friend.status,
            scores: request.friend.scores,
            wins: request.friend.wins,
            lose: request.friend.lose,
            createdAt: request.friend.createdAt,
            supporter: supporters.has(request.friend.id),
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
    params: FindAllFriend,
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
          case "friend": {
            return "F.id";
          }
          default:
            return undefined;
        }
      };

      const data = await findPaginationWithParams(
        this.friendRepository,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            { join: "R.friend", select: "F" },
            { join: "R.user", select: "U" },
          ],
          integerLike: ["R.id", "F.id", "U.id"],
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
          friend: request.friend.id,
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

  async removeUser(
    { id }: DefaultIdDto,
    token: AuthPayload,
  ): Promise<typeHttpResponse<null>> {
    try {
      const userToken = token;

      const userFind = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id: userToken.sub.id })
        .getOne();

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const friendFind = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id })
        .getOne();

      if (!friendFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (friendFind.id === userFind.id) {
        throw new HttpException(
          errorMessageValidation.incorrect("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      const findFriendUser = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: userFind.id })
        .andWhere("R.friend = :friend", { friend: friendFind.id })
        .getOne();

      const findFriendFriend = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: friendFind.id })
        .andWhere("R.friend = :friend", { friend: userFind.id })
        .getOne();

      if (findFriendUser && findFriendFriend) {
        await this.friendRepository.delete({ id: findFriendUser.id });
        await this.friendRepository.delete({ id: findFriendFriend.id });
        this.social.toUser(friendFind.id, "friend:removed", {
          userId: userFind.id,
        });
      } else {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend relations"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const friend: any = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id })
        .leftJoinAndSelect("R.user", "RU")
        .leftJoinAndSelect("R.friend", "RF")
        .getOne();

      if (!friend) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend relation"),
          HttpStatus.NOT_FOUND,
        );
      }

      const user = friend.user.id;
      const friendUser = friend.friend.id;

      const findFriend = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id: friendUser })
        .getOne();

      if (!findFriend) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend"),
          HttpStatus.NOT_FOUND,
        );
      }

      const findFriendRelation = await this.friendRepository
        .createQueryBuilder("R")
        .where("R.user = :user", { user: friendUser })
        .andWhere("R.friend = :friend", { friend: user })
        .getOne();

      if (!findFriendRelation) {
        throw new HttpException(
          errorMessageValidation.isNotFound("friend relations"),
          HttpStatus.NOT_FOUND,
        );
      } else {
        await this.friendRepository.delete({ id: findFriendRelation.id });
        await this.friendRepository.delete({ id });
      }

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
