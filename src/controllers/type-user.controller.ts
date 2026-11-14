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
import { AdminAuth } from "@middleware";
import {
  CreateTypeUserDto,
  UpdateTypeUserDto,
  FindAllTypeUserDto,
} from "@dto/type-user";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("type-user")
export class TypeUserController {
  constructor(private readonly typeUserService: TypeUserService) {}

  @AdminAuth(10)
  @Post()
  create(@Body() createTypeUserDto: CreateTypeUserDto) {
    return this.typeUserService.create(createTypeUserDto);
  }

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllTypeUserDto) {
    return this.typeUserService.findAll(params);
  }

  @AdminAuth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.typeUserService.findOne(+id);
  }

  @AdminAuth(10)
  @Patch()
  update(@Body() updateTypeUserDto: UpdateTypeUserDto) {
    return this.typeUserService.update(updateTypeUserDto);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.typeUserService.remove(body);
  }
}
