import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Query,
} from "@nestjs/common";

import { Auth, AdminAuth } from "@middleware";
import { BlockService } from "services/block.service";
import { AuthUser } from "@utils/decorators";
import { AuthPayload } from "@utils/auth";
import { CreateDto } from "@dto/block/create.dto";
import { DefaultIdDto } from "@utils/class";
import { FindAllBlock, FindAllBlockUser } from "@dto/block";

@Controller("block")
export class BlockController {
  constructor(private readonly blockService: BlockService) {}

  @Auth(1)
  @Post("user")
  createUser(@Body() createDto: DefaultIdDto, @AuthUser() token: AuthPayload) {
    return this.blockService.createUser(createDto, token);
  }

  @AdminAuth(10)
  @Post()
  create(@Body() createDto: CreateDto) {
    return this.blockService.create(createDto);
  }

  @Auth(1)
  @Delete("user")
  removeByUser(@Body() body: DefaultIdDto, @AuthUser() token: AuthPayload) {
    return this.blockService.removeUser(body, token);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.blockService.remove(body);
  }

  @Auth(1)
  @Get("user")
  findAllUser(@Query() params: FindAllBlockUser, @AuthUser() token: AuthPayload) {
    return this.blockService.findAllUser(params, token);
  }

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllBlock) {
    return this.blockService.findAll(params);
  }
}
