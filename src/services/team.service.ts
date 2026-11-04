import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { FindAllTeamDto } from "@dto/team";
import { typeHttpResponse } from "@utils/types";
import { findPaginationWithParams } from "@utils/helpers";
import { RoomEntity, TeamEntity } from "@entities";
import { errorMessageValidation } from "@utils/constance/errors";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Injectable()
export class TeamService {
  constructor(
    @InjectRepository(TeamEntity)
    private readonly team: Repository<TeamEntity>,
    @InjectRepository(RoomEntity)
    private readonly room: Repository<RoomEntity>,
  ) {}

  async findAll(
    params: FindAllTeamDto,
  ): Promise<typeHttpResponse<{ list: TeamEntity[]; pages: number }>> {
    try {
      const getBy = (by: string) => {
        switch (by) {
          case "id": {
            return "R.id";
          }
          case "createdAt": {
            return "R.createdAt";
          }
          case "color": {
            return "R.color";
          }
          case "room": {
            return "RO.id";
          }
          default: {
            return "R.id";
          }
        }
      };

      const data = await findPaginationWithParams(
        this.team,
        {
          ...params,
          likeBy: getBy(params.likeBy),
          sortBy: getBy(params.sortBy),
        },
        {
          relations: [
            {
              join: "R.room",
              select: "RO",
            },
          ],
          integerLike: ["R.id", "RO.id"],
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

  async findOne(id: number): Promise<typeHttpResponse<TeamEntity>> {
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

      const team = await this.team.findOne({
        where: { id },
        transaction: true,
      });

      if (!team) {
        throw new HttpException(
          errorMessageValidation.isNotFound("team"),
          HttpStatus.NOT_FOUND,
        );
      }

      return { statusCode: HttpStatus.OK, data: team };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }

  async remove({ id }: DefaultIdDto): Promise<typeHttpResponse<null>> {
    try {
      const team = await this.team.findOne({ where: { id } });

      if (!team) {
        throw new HttpException(
          errorMessageValidation.isNotFound("team"),
          HttpStatus.NOT_FOUND,
        );
      }

      const roomFind = await this.room.findOne({
        where: { teams: { id } },
      });

      if (roomFind) {
        throw new HttpException(
          errorMessageValidation.isUsed("room"),
          HttpStatus.CONFLICT,
        );
      }

      await this.team.delete(id);

      return { statusCode: HttpStatus.OK };
    } catch (e) {
      console.error("Error: ", e);
      throw new HttpException(e.response, e.status);
    }
  }
}
