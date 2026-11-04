import { Controller, Get, Query } from "@nestjs/common";

import { RoomListService } from "@services";
import { Auth } from "@middleware";
import { ListRoomDto } from "@dto/room";
import { AuthUser } from "@utils/decorators";
import { AuthPayload } from "@utils/auth";

@Controller("rooms")
export class RoomListController {
  constructor(private readonly roomList: RoomListService) {}

  @Auth(0)
  @Get()
  list(@AuthUser() auth: AuthPayload, @Query() params: ListRoomDto) {
    return this.roomList.list(auth.sub.id, params);
  }
}
