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
import { Auth } from "@middleware";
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

  @Auth(10)
  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.userService.create(dto);
  }

  @Auth(10)
  @Get()
  findAll(@Query() params: FindAllUserDto) {
    return this.userService.findAll(params);
  }

  @Auth(2)
  @Get("/types-users")
  chartUserTypes(@Query() params: ChartTypesUserDto) {
    return this.userService.typesUsers(params);
  }

  @Auth(2)
  @Get("/chart-registration")
  chartRegistrationUsers(@Query() params: ChartRegistrationUserDto) {
    return this.userService.chartRegistrationUsers(params);
  }

  @Auth(10)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.userService.findOne(+id);
  }

  @Auth(10)
  @Patch()
  update(@Body() updateUserDto: UpdateUserDto) {
    return this.userService.update(updateUserDto);
  }

  @Auth(10)
  @Delete()
  remove(@Body() body: DefaultIdDto) {
    return this.userService.remove(body);
  }
}
