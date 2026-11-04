import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { RoomEntity, UserEntity, WordsEntity } from "@entities";
import { typeHttpResponse } from "@utils/types";
import { RoomStatus } from "@utils/constance";

export type TAdminStats = {
  users: number;
  usersThisYear: number;
  usersPrevYear: number;
  words: number;
  roomsLive: number;
};

@Injectable()
export class StatsService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(WordsEntity)
    private readonly wordsRepository: Repository<WordsEntity>,
    @InjectRepository(RoomEntity)
    private readonly roomRepository: Repository<RoomEntity>,
  ) {}

  async getStats(): Promise<typeHttpResponse<TAdminStats>> {
    try {
      const year = new Date().getFullYear();

      const registeredIn = (y: number) =>
        this.userRepository
          .createQueryBuilder("user")
          .where("EXTRACT(YEAR FROM user.createdAt) = :year", { year: y })
          .getCount();

      const [users, usersThisYear, usersPrevYear, words, roomsLive] =
        await Promise.all([
          this.userRepository.count(),
          registeredIn(year),
          registeredIn(year - 1),
          this.wordsRepository.count(),
          // a room is live until its game has ended
          this.roomRepository
            .createQueryBuilder("room")
            .where("room.status != :end", { end: RoomStatus.END })
            .getCount(),
        ]);

      return {
        statusCode: HttpStatus.OK,
        data: { users, usersThisYear, usersPrevYear, words, roomsLive },
      };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
