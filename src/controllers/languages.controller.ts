import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from "@nestjs/common";

import { LanguagesService } from "@services";
import { AdminAuth } from "@middleware";
import {
  CreateLanguageDto,
  UpdateLanguageDto,
  FindAllLanguagesDto,
} from "@dto/languages";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("languages")
export class LanguagesController {
  constructor(private readonly languagesService: LanguagesService) {}

  @AdminAuth(10)
  @Post()
  create(@Body() createLanguageDto: CreateLanguageDto) {
    return this.languagesService.create(createLanguageDto);
  }

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllLanguagesDto) {
    return this.languagesService.findAll(params);
  }

  @Get("/able")
  findAble() {
    return this.languagesService.findAble();
  }

  @AdminAuth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.languagesService.findOne(+id);
  }

  @AdminAuth(10)
  @Patch()
  update(@Body() updateLanguageDto: UpdateLanguageDto) {
    return this.languagesService.update(updateLanguageDto);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.languagesService.remove(body);
  }
}
