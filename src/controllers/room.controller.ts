import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Body,
  Param,
  Delete,
  Query,
} from "@nestjs/common";

import { CompanyService, RoomService, WordSetService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";
import { Auth, AdminAuth } from "@middleware";
import { CreateRoomDto, FindAllRoomDto } from "@dto/room";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("room")
export class RoomController {
  constructor(
    private readonly roomService: RoomService,
    private readonly wordSets: WordSetService,
    private readonly companies: CompanyService,
  ) {}

  @Auth(0)
  @Post()
  async create(@AuthUser() a: AuthPayload, @Body() createRoomDto: CreateRoomDto) {
    if (createRoomDto.wordSetId) {
      // a word set of the player (own or bought) is played through its hidden category
      if (createRoomDto.creator !== a.sub.id) throw new ForbiddenException();
      const mat = await this.wordSets.forRoom(a.sub.id, createRoomDto.wordSetId);
      createRoomDto.categoryWords = mat.category;
      createRoomDto.languageWords = mat.wordLang;
      if (createRoomDto.translationCard) createRoomDto.translationWords = mat.transLang;
    }
    if (createRoomDto.companyId) {
      if (createRoomDto.creator !== a.sub.id) throw new ForbiddenException();
      if (!(await this.companies.isMember(createRoomDto.companyId, a.sub.id))) throw new ForbiddenException();
    }
    return this.roomService.create(createRoomDto);
  }

  @Auth(0)
  @Get("create-params")
  getCreateParams() {
    return this.roomService.getCreateParams();
  }

  @AdminAuth(10)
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
