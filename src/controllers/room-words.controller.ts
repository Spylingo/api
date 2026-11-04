import {
  Controller,
  Get,
  Body,
  Param,
  Delete,
  Query,
} from "@nestjs/common";

import { RoomWordsService } from "@services";
import { Auth } from "@middleware";
import { FindAllRoomWordDto } from "@dto/room-words";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("room-words")
export class RoomWordsController {
  constructor(private readonly roomWordsService: RoomWordsService) {}

  @Auth(10)
  @Get()
  findAll(@Query() params: FindAllRoomWordDto) {
    return this.roomWordsService.findAll(params);
  }

  @Auth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.roomWordsService.findOne(+id);
  }

  @Auth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.roomWordsService.remove(body);
  }
}
