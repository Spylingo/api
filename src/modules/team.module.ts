import { Module } from "@nestjs/common";

import { TeamController } from "@controllers";
import { TeamService } from "@services";
import { TypeOrmModule } from "@nestjs/typeorm";
import { RoomEntity, TeamEntity } from "@entities";

@Module({
  imports: [TypeOrmModule.forFeature([TeamEntity, RoomEntity])],
  controllers: [TeamController],
  providers: [TeamService],
})
export class TeamModule {}
