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

import { AdminAuth } from "@middleware";
import { CategoryWordsService } from "@services";
import {
  CreateCategoryWordDto,
  UpdateCategoryWordDto,
  FindAllCategoryWordsDto,
} from "@dto/category-words";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("category-words")
export class CategoryWordsController {
  constructor(private readonly categoryWordsService: CategoryWordsService) {}

  @AdminAuth(2)
  @Post()
  createCategoryWords(@Body() createCategoryWordDto: CreateCategoryWordDto) {
    return this.categoryWordsService.create(createCategoryWordDto);
  }

  @AdminAuth(2)
  @Get()
  findAllCategoryWords(@Query() params: FindAllCategoryWordsDto) {
    return this.categoryWordsService.findAll(params);
  }

  @AdminAuth(2)
  @Get(":id")
  findOneCategoryWords(@Param("id") id: string) {
    return this.categoryWordsService.findOne(+id);
  }

  @AdminAuth(2)
  @Patch()
  updateCategoryWords(@Body() updateCategoryWordDto: UpdateCategoryWordDto) {
    return this.categoryWordsService.update(updateCategoryWordDto);
  }

  @AdminAuth(2)
  @Delete()
  removeCategoryWords(@Body() body: DefaultIdDto) {
    return this.categoryWordsService.remove(body);
  }
}
