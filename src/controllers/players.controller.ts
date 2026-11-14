import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from "@nestjs/common";

import { PlayersService } from "@services";
import { AdminAuth } from "@middleware";
import { CreatePlayerDto, UpdatePlayerDto } from "@dto/player";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("players")
export class PlayersController {
  constructor(private readonly playersService: PlayersService) {}

  @AdminAuth(10)
  @Post()
  create(@Body() createPlayerDto: CreatePlayerDto) {
    return this.playersService.create(createPlayerDto);
  }

  @AdminAuth(10)
  @Get()
  findAll() {
    return this.playersService.findAll();
  }

  @AdminAuth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.playersService.findOne(+id);
  }

  @AdminAuth(10)
  @Patch(":id")
  update(@Body() updatePlayerDto: UpdatePlayerDto) {
    return this.playersService.update(updatePlayerDto);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.playersService.remove(body);
  }
}
