import {
  Controller,
  Get,
  Param,
  Delete,
  Query,
  Body,
} from "@nestjs/common";

import { TeamService } from "@services";
import { AdminAuth } from "@middleware";
import { FindAllTeamDto } from "@dto/team";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("team")
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllTeamDto) {
    return this.teamService.findAll(params);
  }

  @AdminAuth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.teamService.findOne(+id);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.teamService.remove(body);
  }
}
