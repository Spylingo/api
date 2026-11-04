import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  Query,
} from "@nestjs/common";

import { RoomService } from "@services";
import { Auth } from "@middleware";
import { CreateRoomDto, FindAllRoomDto } from "@dto/room";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("room")
export class RoomController {
  constructor(private readonly roomService: RoomService) {}

  @Auth(0)
  @Post()
  create(@Body() createRoomDto: CreateRoomDto) {
    return this.roomService.create(createRoomDto);
  }

  @Auth(0)
  @Get("create-params")
  getCreateParams() {
    return this.roomService.getCreateParams();
  }

  @Auth(10)
  @Get()
  findAll(@Query() params: FindAllRoomDto) {
    return this.roomService.findAll(params);
  }

  @Auth(0)
  @Get(":code")
  findOne(@Param("code") code: string) {
    return this.roomService.findOne(code);
  }

  @Auth(0)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.roomService.remove(body);
  }
}
