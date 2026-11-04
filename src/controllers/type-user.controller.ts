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

import { TypeUserService } from "@services";
import { Auth } from "@middleware";
import {
  CreateTypeUserDto,
  UpdateTypeUserDto,
  FindAllTypeUserDto,
} from "@dto/type-user";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("type-user")
export class TypeUserController {
  constructor(private readonly typeUserService: TypeUserService) {}

  @Auth(10)
  @Post()
  create(@Body() createTypeUserDto: CreateTypeUserDto) {
    return this.typeUserService.create(createTypeUserDto);
  }

  @Auth(10)
  @Get()
  findAll(@Query() params: FindAllTypeUserDto) {
    return this.typeUserService.findAll(params);
  }

  @Auth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.typeUserService.findOne(+id);
  }

  @Auth(10)
  @Patch()
  update(@Body() updateTypeUserDto: UpdateTypeUserDto) {
    return this.typeUserService.update(updateTypeUserDto);
  }

  @Auth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.typeUserService.remove(body);
  }
}
