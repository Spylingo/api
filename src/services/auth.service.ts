import { isValidNickname, normalizeEmail } from "./account.rules";
import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { compare, hash } from "bcrypt";
import { createHash, randomBytes, randomInt } from "crypto";

import { typeHttpResponse } from "@utils/types";
import {
  BlockEntity,
  FriendEntity,
  TypeUserEntity,
  UserEntity,
} from "@entities";
import {
  RegisterDto,
  LoginDto,
  UpdateUserDto,
  FindSearchUserDto,
  GuestDto,
} from "@dto/auth";
import { errorMessageValidation } from "@utils/constance/errors";
import { loginRegEx } from "@utils/constance";
import { AuthPayload } from "@utils/auth";
import { findPaginationWithParams } from "@utils/helpers";

// Compared against when the username is unknown, to keep login timing flat.
const DUMMY_PASSWORD_HASH =
  "$2b$10$KXVXAtbO.RNswcgzlbrUJe0KwmoJH.66TcIzL3qYBQV74tpZQWnLa";

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(TypeUserEntity)
    private readonly typeUserRepository: Repository<TypeUserEntity>,
    @InjectRepository(BlockEntity)
    private readonly blockRepository: Repository<BlockEntity>,
    @InjectRepository(FriendEntity)
    private readonly friendRepository: Repository<FriendEntity>,
  ) {}

  async registration(
    dto: RegisterDto,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const findUser = await this.userRepository.findOne({
        where: { username: dto.username },
      });

      if (findUser) {
        throw new HttpException(
          errorMessageValidation.isAlready("username"),
          HttpStatus.CONFLICT,
        );
      }

      const findUserStatus = await this.typeUserRepository.findOne({
        where: { type: "user" },
      });
      if (!findUserStatus) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const newUser = new UserEntity();
      // only these fields come from the client: the body also carries `type`,
      // `scores` and the like, which must never be trusted
      newUser.type = findUserStatus;
      newUser.username = dto.username;
      newUser.color = dto.color;
      newUser.dateRecover = dto.dateRecover;
      newUser.adultConfirmedAt = new Date();
      newUser.password = await hash(dto.password, 10);

      const data = await this.userRepository.save(newUser);
      delete data.password;


      return {
        statusCode: HttpStatus.CREATED,
        data: { user: data },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  /**
   * Signs a guest in. A known `guestKey` brings back the same guest; otherwise
   * a new guest account is created and its secret key is returned once, for
   * the client to keep.
   */
  async guest(
    dto: GuestDto,
  ): Promise<typeHttpResponse<{ user: UserEntity; guestKey: string }>> {
    try {
      const hashKey = (key: string) =>
        createHash("sha256").update(key).digest("hex");

      if (dto.guestKey) {
        const known = await this.userRepository.findOne({
          where: { guestKeyHash: hashKey(dto.guestKey) },
        });
        if (known) {
          return {
            statusCode: HttpStatus.OK,
            data: { user: known, guestKey: dto.guestKey },
          };
        }
      }

      const guestType = await this.typeUserRepository.findOne({
        where: { type: "guest" },
      });
      if (!guestType) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      const nick = dto.username.trim();
      let username = nick;
      for (let i = 0; i < 5; i++) {
        if (!(await this.userRepository.findOne({ where: { username } }))) {
          break;
        }
        username = `${nick.slice(0, 11)}_${randomInt(1000, 10000)}`;
      }

      const guestKey = randomBytes(32).toString("hex");
      const newUser = new UserEntity();
      newUser.type = guestType;
      newUser.username = username;
      newUser.color =
        dto.color ??
        `#${randomInt(0x222222, 0xdddddd).toString(16).padStart(6, "0")}`;
      newUser.password = await hash(randomBytes(24).toString("hex"), 10);
      newUser.dateRecover = new Date();
      newUser.guestKeyHash = hashKey(guestKey);

      const data = await this.userRepository.save(newUser);
      delete data.password;
      delete data.guestKeyHash;

      return {
        statusCode: HttpStatus.CREATED,
        data: { user: data, guestKey },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  /** Three free usernames close to `username`. */
  private async suggestUsernames(username: string): Promise<string[]> {
    const suggestions: string[] = [];
    for (let i = 0; i < 30 && suggestions.length < 3; i++) {
      const candidate = `${username.slice(0, 17)}${randomInt(10, 1000)}`;
      if (
        !suggestions.includes(candidate) &&
        !(await this.findByNickname(candidate))
      ) {
        suggestions.push(candidate);
      }
    }
    return suggestions;
  }

  /** Case-insensitive lookup (nicknames are unique ignoring case). */
  private findByNickname(nickname: string): Promise<UserEntity | null> {
    return this.userRepository
      .createQueryBuilder("U")
      .where("lower(U.username) = lower(:nickname)", { nickname })
      .getOne();
  }

  /** Public availability check for the registration form. */
  async nicknameAvailable(
    nickname: string,
  ): Promise<typeHttpResponse<{ free: boolean; valid: boolean; suggestions: string[] }>> {
    const valid = isValidNickname(nickname);
    if (!valid) {
      return { statusCode: HttpStatus.OK, data: { free: false, valid, suggestions: [] } };
    }
    const free = !(await this.findByNickname(nickname));
    return {
      statusCode: HttpStatus.OK,
      data: { free, valid, suggestions: free ? [] : await this.suggestUsernames(nickname) },
    };
  }

  /** Whether a username is free (the caller's own name counts as free); if not, alternatives. */
  async usernameFree(
    id: number,
    username: string,
  ): Promise<typeHttpResponse<{ free: boolean; suggestions: string[] }>> {
    const found = await this.findByNickname(username);
    const free = !found || found.id === id;
    return {
      statusCode: HttpStatus.OK,
      data: {
        free,
        suggestions: free ? [] : await this.suggestUsernames(username),
      },
    };
  }

  /** Records the 18+ confirmation (idempotent: the first date is kept). */
  async confirmAdult(id: number): Promise<typeHttpResponse<{ adultConfirmedAt: Date }>> {
    const user = await this.userRepository.findOne({ where: { id } });
    if (!user) throw new HttpException(errorMessageValidation.isNotFound("user"), HttpStatus.NOT_FOUND);
    if (!user.adultConfirmedAt) {
      user.adultConfirmedAt = new Date();
      await this.userRepository.save(user);
    }
    return { statusCode: HttpStatus.OK, data: { adultConfirmedAt: user.adultConfirmedAt } };
  }

  /**
   * Turns the signed-in guest into a regular account in place: the row (and so
   * the history, scores and room seats) stays, only the identity changes.
   * A taken username answers 409 with three free alternatives.
   */
  async upgradeGuest(
    id: number,
    dto: RegisterDto,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const guest = await this.userRepository.findOne({ where: { id } });
      if (!guest || guest.type?.type !== "guest") {
        throw new HttpException(
          errorMessageValidation.incorrect("account type"),
          HttpStatus.FORBIDDEN,
        );
      }

      const taken = await this.userRepository.findOne({
        where: { username: dto.username },
      });
      if (taken && taken.id !== guest.id) {
        const suggestions = await this.suggestUsernames(dto.username);
        throw new HttpException(
          {
            statusCode: HttpStatus.CONFLICT,
            message: errorMessageValidation.isAlready("username"),
            suggestions,
          },
          HttpStatus.CONFLICT,
        );
      }

      const userType = await this.typeUserRepository.findOne({
        where: { type: "user" },
      });
      if (!userType) {
        throw new HttpException(
          errorMessageValidation.isNotFound("type user"),
          HttpStatus.NOT_FOUND,
        );
      }

      guest.type = userType;
      guest.username = dto.username;
      guest.password = await hash(dto.password, 10);
      guest.color = dto.color;
      guest.dateRecover = dto.dateRecover;
      guest.adultConfirmedAt = new Date();
      guest.guestKeyHash = null;

      const data = await this.userRepository.save(guest);
      delete data.password;
      delete data.guestKeyHash;

      return { statusCode: HttpStatus.OK, data: { user: data } };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  /**
   * Signs the guest into an existing account and folds the guest into it:
   * scores, wins and losses are added up, rooms move over, the guest is deleted.
   */
  async mergeGuest(
    id: number,
    dto: LoginDto,
    /** Runs before anything is written; throwing aborts the merge (e.g. a live room). */
    beforeMerge?: (guest: UserEntity, target: UserEntity) => Promise<void>,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const guest = await this.userRepository.findOne({ where: { id } });
      if (!guest || guest.type?.type !== "guest") {
        throw new HttpException(
          errorMessageValidation.incorrect("account type"),
          HttpStatus.FORBIDDEN,
        );
      }

      const login = dto.username.trim();
      const target = login.includes("@")
        ? await this.userRepository.findOne({ where: { email: normalizeEmail(login) } })
        : await this.findByNickname(login);
      const valid = await compare(
        dto.password,
        target?.password ?? DUMMY_PASSWORD_HASH,
      );
      if (!target || !valid || target.type?.type === "guest") {
        throw new HttpException(
          errorMessageValidation.invalidCredentials,
          HttpStatus.UNAUTHORIZED,
        );
      }

      if (!target.emailVerifiedAt) {
        // the target must be a playable account: confirm (or add) the mailbox first
        throw new HttpException(
          { statusCode: HttpStatus.FORBIDDEN, code: "EMAIL_NOT_VERIFIED", message: "EMAIL_NOT_VERIFIED" },
          HttpStatus.FORBIDDEN,
        );
      }

      await beforeMerge?.(guest, target);

      await this.userRepository.manager.transaction(async (manager) => {
        await manager.query(
          `UPDATE "room_entity" SET "creator" = $1 WHERE "creator" = $2`,
          [target.id, guest.id],
        );
        await manager.query(
          `UPDATE "customers_entity" SET "user" = $1 WHERE "user" = $2`,
          [target.id, guest.id],
        );
        await manager.update(UserEntity, target.id, {
          scores: target.scores + guest.scores,
          wins: target.wins + guest.wins,
          lose: target.lose + guest.lose,
        });
        await manager.delete(UserEntity, guest.id);
      });

      const user = await this.userRepository.findOne({
        where: { id: target.id },
      });
      delete user.password;

      return { statusCode: HttpStatus.OK, data: { user } };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async login(
    dto: LoginDto,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const userByUsername = await this.userRepository.findOne({
        where: { username: dto.username },
      });

      // Unknown user and wrong password must look identical (and cost the
      // same time), otherwise the form reveals which usernames exist.
      const isPasswordCorrect = await compare(
        dto.password,
        userByUsername?.password ?? DUMMY_PASSWORD_HASH,
      );

      if (!userByUsername || !isPasswordCorrect) {
        throw new HttpException(
          errorMessageValidation.invalidCredentials,
          HttpStatus.UNAUTHORIZED,
        );
      }

      delete userByUsername.password;


      return {
        statusCode: HttpStatus.OK,
        data: { user: userByUsername },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async update(
    dto: UpdateUserDto,
  ): Promise<typeHttpResponse<{ user: UserEntity }>> {
    try {
      const userByUsername = await this.userRepository.findOne({
        where: { id: dto.id },
      });
      if (!userByUsername) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.NOT_FOUND,
        );
      }

      if (dto?.color) {
        userByUsername.color = dto?.color;
      }

      if (dto?.status) {
        userByUsername.status = dto?.status;
      }

      if (dto?.username) {
        const isGuest = userByUsername.type?.type === "guest";
        const nick = dto.username.trim();
        const valid = isGuest
          ? /^[\p{L}\p{N}_-]{3,16}$/u.test(nick)
          : loginRegEx.test(nick);
        if (!valid && nick !== userByUsername.username) {
          throw new HttpException(
            isGuest
              ? errorMessageValidation.guestName
              : errorMessageValidation.usernameUser,
            HttpStatus.BAD_REQUEST,
          );
        }
        dto.username = nick;
        const userUsername = await this.userRepository.findOne({
          where: { username: dto?.username },
        });
        if (userUsername && dto.id !== userUsername.id) {
          throw new HttpException(
            errorMessageValidation.isAlready("username"),
            HttpStatus.BAD_REQUEST,
          );
        } else {
          userByUsername.username = dto?.username;
        }
      }

      if (dto.newPassword) {
        if (!dto.password) {
          throw new HttpException(
            errorMessageValidation.currentPasswordRequired,
            HttpStatus.BAD_REQUEST,
          );
        } else {
          const isPasswordCorrect = await compare(
            dto.password,
            userByUsername.password,
          );
          if (isPasswordCorrect) {
            userByUsername.password = await hash(dto.newPassword, 10);
          } else {
            throw new HttpException(
              errorMessageValidation.incorrect("current password"),
              HttpStatus.BAD_REQUEST,
            );
          }
        }
      }

      if (dto.dateRecover) {
        if (!dto.password) {
          throw new HttpException(
            errorMessageValidation.currentPasswordRequired,
            HttpStatus.BAD_REQUEST,
          );
        } else {
          const isPasswordCorrect = await compare(
            dto.password,
            userByUsername.password,
          );
          if (isPasswordCorrect) {
            userByUsername.dateRecover = dto.dateRecover;
          } else {
            throw new HttpException(
              errorMessageValidation.incorrect("current password"),
              HttpStatus.BAD_REQUEST,
            );
          }
        }
      }

      const data = await this.userRepository.save(userByUsername);
      delete data.password;


      return {
        statusCode: HttpStatus.OK,
        data: { user: userByUsername },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async me(id: number): Promise<typeHttpResponse<{ user: UserEntity }>> {
    const user = await this.userRepository.findOne({ where: { id } });
    if (!user) {
      throw new HttpException(
        errorMessageValidation.isNotFound("user"),
        HttpStatus.NOT_FOUND,
      );
    }
    delete user.password;
    return { statusCode: HttpStatus.OK, data: { user } };
  }

  async findSearch(
    params: FindSearchUserDto,
    token: AuthPayload,
  ): Promise<
    typeHttpResponse<{
      list: Omit<
        UserEntity,
        | "password"
        | "type"
        | "dateRecover"
        | "scores"
        | "user"
        | "customers"
        | "friend"
        | "rooms"
        | "email"
        | "emailVerifiedAt"
        | "birthDate"
        | "googleSub"
        | "newsOptIn"
        | "emailStatus"
      >[];
      pages: number;
    }>
  > {
    try {
      const userFind = await this.userRepository
        .createQueryBuilder("R")
        .where("R.id = :id", { id: token.sub.id })
        .getOne();

      if (!userFind) {
        throw new HttpException(
          errorMessageValidation.isNotFound("user"),
          HttpStatus.BAD_REQUEST,
        );
      }

      // Получаем идентификаторы заблокированных пользователей текущим пользователем
      const blockedUserIds = this.blockRepository
        .createQueryBuilder("R")
        .select("R.block")
        .where("R.user = :user", { user: userFind.id });

      // Получаем идентификаторы пользователей, которые заблокировали текущего пользователя
      const blockedByUserIds = this.blockRepository
        .createQueryBuilder("R")
        .select("R.user")
        .where("R.block = :user", { user: userFind.id });

      // Подзапрос для получения ID друзей текущего пользователя
      const friendUserIds = this.friendRepository
        .createQueryBuilder("R")
        .select("R.friend") // Предположим, что friendUserId — ID друга
        .where("R.user = :user", { user: userFind.id });

      const repo = this.userRepository
        .createQueryBuilder("R")
        .innerJoin("R.type", "T")
        // guests have no friends list, so they never show up in search
        .where("T.type != :guestType", { guestType: "guest" })
        .andWhere("R.id NOT IN (" + blockedUserIds.getQuery() + ")")
        .andWhere("R.id NOT IN (" + blockedByUserIds.getQuery() + ")")
        .andWhere("R.id NOT IN (" + friendUserIds.getQuery() + ")")
        .andWhere("R.id != :user", { user: userFind.id }) // Исключаем самого себя
        .andWhere("R.username ILIKE :searchTerm", {
          searchTerm: `%${params.like}%`,
        }) // Поиск по имени пользователя
        .setParameters(blockedUserIds.getParameters())
        .setParameters(friendUserIds.getParameters());

      if (params?.sortWay) {
        repo.orderBy("R.id", params.sortWay);
      } else {
        repo.orderBy(`R.id`, "ASC");
      }

      if (params?.count) {
        repo.take(params.count);
      } else {
        repo.take(10);
      }

      if (params?.page) {
        repo.skip((params.page - 1) * (params.count ? params.count : 10));
      } else {
        repo.skip(0);
      }

      const list = await repo.getMany();

      const pages = Math.ceil((await repo.getCount()) / (params.count ?? 10));

      if (list.length === 0) {
        return {
          statusCode: HttpStatus.OK,
          data: { list: [], pages: 1 },
        };
      }

      return {
        statusCode: HttpStatus.OK,
        data: {
          pages,
          list: list.map((user) => ({
            id: user.id,
            username: user.username,
            color: user.color,
            status: user.status,
            avatar: user.avatar,
            createdAt: user.createdAt,
            lose: user.lose,
            wins: user.wins,
          })),
        },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
