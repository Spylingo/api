import {
  Controller,
  Get,
  Body,
  Patch,
  Param,
  Delete,
  Post,
  Query,
} from "@nestjs/common";

import { UserService } from "@services";
import { AdminAuth } from "@middleware";
import {
  ChartRegistrationUserDto,
  ChartTypesUserDto,
  CreateUserDto,
  FindAllUserDto,
  UpdateUserDto,
} from "@dto/user";
import { DefaultIdDto } from "@utils/class/defaultId.dto";

@Controller("user")
export class UserController {
  constructor(private readonly userService: UserService) {}

  @AdminAuth(10)
  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.userService.create(dto);
  }

  @AdminAuth(10)
  @Get()
  findAll(@Query() params: FindAllUserDto) {
    return this.userService.findAll(params);
  }

  @AdminAuth(2)
  @Get("/types-users")
  chartUserTypes(@Query() params: ChartTypesUserDto) {
    return this.userService.typesUsers(params);
  }

  @AdminAuth(2)
  @Get("/chart-registration")
  chartRegistrationUsers(@Query() params: ChartRegistrationUserDto) {
    return this.userService.chartRegistrationUsers(params);
  }

  @AdminAuth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.userService.findOne(+id);
  }

  @AdminAuth(10)
  @Patch()
  update(@Body() updateUserDto: UpdateUserDto) {
    return this.userService.update(updateUserDto);
  }

  @AdminAuth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.userService.remove(body);
  }
}
