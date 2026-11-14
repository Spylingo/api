import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  AcademyClassEntity,
  AcademyGameEntity,
  AcademyGameStudentEntity,
  AcademyMissionEntity,
  AcademyStudentEntity,
  AcademyTeacherEntity,
  AcademyWordListEntity,
  AcademyWordStatEntity,
  MailMessageEntity,
  MailThreadEntity,
  SchoolEntity,
  SchoolLeadEntity,
  SchoolMemberEntity,
  TypeUserEntity,
  UserEntity,
  WordSetEntity,
} from "@entities";
import { AcademyController, AcademyJoinController, AdminSchoolsController, SchoolController } from "@controllers";
import { AcademyJoinService, AcademyLessonService, AcademyReportService, AcademyService, SchoolService } from "@services";
import { RoomModule } from "modules/room.module";
import { RedisModule } from "modules/redis.module";

@Module({
  imports: [
    RedisModule,
    RoomModule,
    TypeOrmModule.forFeature([
      AcademyTeacherEntity,
      AcademyClassEntity,
      AcademyStudentEntity,
      AcademyWordListEntity,
      AcademyMissionEntity,
      AcademyGameEntity,
      AcademyGameStudentEntity,
      AcademyWordStatEntity,
      MailMessageEntity,
      MailThreadEntity,
      SchoolEntity,
      SchoolLeadEntity,
      SchoolMemberEntity,
      UserEntity,
      TypeUserEntity,
      WordSetEntity,
    ]),
  ],
  controllers: [AcademyController, AcademyJoinController, SchoolController, AdminSchoolsController],
  providers: [SchoolService, AcademyService, AcademyJoinService, AcademyLessonService, AcademyReportService],
  exports: [SchoolService, AcademyService, AcademyJoinService, AcademyLessonService, AcademyReportService],
})
export class AcademyModule {}
