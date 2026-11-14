import {
  Controller,
  Get,
  Post,
  Body,
  Delete,
  Query,
} from "@nestjs/common";

import { FriendService } from "@services";
import { Auth, AdminAuth } from "@middleware";
import { DefaultIdDto } from "@utils/class";
import { AuthUser } from "@utils/decorators";
import { AuthPayload } from "@utils/auth";
import { FindAllRoomWordDto } from "@dto/room-words";
import { CreateFriendDto, FindAllFriend, FindAllFriendUser } from "@dto/friend";

@Controller("friend")
export class FriendController {
  constructor(private readonly friendService: FriendService) {}

  @AdminAuth(10)
  @Post()
  create(@Body() body: CreateFriendDto) {
    return this.friendService.create(body);
  }

  @Auth(1)
  @Post("user")
  createByUser(@Body() body: DefaultIdDto, @AuthUser() token: AuthPayload) {
    return this.friendService.createByUser(body, token);
  }

  @Auth(1)
  @Get("user")
  findAllUser(@Query() params: FindAllFriendUser, @AuthUser() token: AuthPayload) {
    return this.friendService.findAllUser(params, token);
  }

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllFriend) {
    return this.friendService.findAll(params);
  }

  @Auth(1)
  @Delete("user")
  removeByUser(@Body() body: DefaultIdDto, @AuthUser() token: AuthPayload) {
    return this.friendService.removeUser(body, token);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.friendService.remove(body);
  }
}
