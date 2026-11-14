import {
  Controller,
  Get,
  Body,
  Param,
  Delete,
  Query,
} from "@nestjs/common";

import { RoomWordsService } from "@services";
import { AdminAuth } from "@middleware";
import { FindAllRoomWordDto } from "@dto/room-words";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("room-words")
export class RoomWordsController {
  constructor(private readonly roomWordsService: RoomWordsService) {}

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllRoomWordDto) {
    return this.roomWordsService.findAll(params);
  }

  @AdminAuth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.roomWordsService.findOne(+id);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.roomWordsService.remove(body);
  }
}
