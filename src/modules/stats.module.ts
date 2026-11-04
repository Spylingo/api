import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { RoomEntity, UserEntity, WordsEntity } from "@entities";
import { StatsController } from "@controllers";
import { StatsService } from "@services";

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, WordsEntity, RoomEntity])],
  controllers: [StatsController],
  providers: [StatsService],
})
export class StatsModule {}
