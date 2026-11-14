import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Delete,
  Query,
  Res,
} from "@nestjs/common";

import { WordsService } from "@services";
import { AdminAuth } from "@middleware";
import {
  CreateWordDto,
  UpdateWordDto,
  FindAllWordDto,
  WordsTypesDto,
} from "@dto/words";
import { DefaultIdDto } from "@utils/class/defaultId.dto";
import { FindTranslateWordDto } from "@dto/words/findTranslate-word.dto";
import { ChartRegistrationUserDto } from "@dto/user";

@Controller("words")
export class WordsController {
  constructor(private readonly wordsService: WordsService) {}

  @AdminAuth(2)
  @Post()
  create(@Body() createWordDto: CreateWordDto) {
    return this.wordsService.create(createWordDto);
  }

  @AdminAuth(2)
  @Get()
  findWords(@Query() params: FindAllWordDto) {
    return this.wordsService.findAll(params);
  }

  @AdminAuth(10)
  @Get("/translate")
  findTranslate(@Query() params: FindTranslateWordDto) {
    return this.wordsService.findTranslate(params);
  }

  @AdminAuth(2)
  @Get("/words-type")
  chartRegistrationUsers(@Query() params: WordsTypesDto) {
    return this.wordsService.chartWords(params);
  }

  @AdminAuth(2)
  @Patch()
  update(@Body() updateWordDto: UpdateWordDto) {
    return this.wordsService.update(updateWordDto);
  }

  @AdminAuth(2)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.wordsService.remove(body);
  }
}
