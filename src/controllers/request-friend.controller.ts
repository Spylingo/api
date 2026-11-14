import {
  Controller,
  Get,
  Post,
  Body,
  Delete,
  Query,
} from "@nestjs/common";

import { RequestFriendService } from "@services";
import { DefaultIdDto } from "@utils/class";
import { Auth, AdminAuth } from "@middleware";
import { FindAllRoomWordDto } from "@dto/room-words";
import { AuthUser } from "@utils/decorators";
import { AuthPayload } from "@utils/auth";
import {
  CreateRequestFriendDto,
  FindAllRequestFriends,
  FindAllRequestFriendsUser,
} from "@dto/request-friend";

@Controller("request-friend")
export class RequestFriendController {
  constructor(private readonly requestFriendService: RequestFriendService) {}

  @AdminAuth(10)
  @Post()
  create(@Body() body: CreateRequestFriendDto) {
    return this.requestFriendService.create(body);
  }

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllRequestFriends) {
    return this.requestFriendService.findAll(params);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.requestFriendService.remove(body);
  }

  @Auth(1)
  @Post("user")
  createUser(@Body() body: DefaultIdDto, @AuthUser() token: AuthPayload) {
    return this.requestFriendService.createUser(body, token);
  }

  @Auth(1)
  @Get("user")
  findAllUser(
    @Query() params: FindAllRequestFriendsUser,
    @AuthUser() token: AuthPayload,
  ) {
    return this.requestFriendService.findAllUser(params, token);
  }

  @Auth(1)
  @Delete("user")
  removeUser(@Body() body: DefaultIdDto, @AuthUser() token: AuthPayload) {
    return this.requestFriendService.removeUser(body, token);
  }
}
