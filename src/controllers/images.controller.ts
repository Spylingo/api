import {
  Body,
  Controller,
  Delete,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

import { ImagesService } from "@services";
import { Auth, AdminAuth } from "@middleware";
import { AuthUser } from "@utils/decorators";
import { AuthPayload } from "@utils/auth";

@Controller("images")
export class ImagesController {
  constructor(private readonly imageService: ImagesService) {}

  @Auth(1)
  @Post()
  @UseInterceptors(FileInterceptor("image"))
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @AuthUser() token: AuthPayload,
  ) {
    return this.imageService.update(token, file);
  }

  @Auth(1)
  @Delete()
  delete(@AuthUser() token: AuthPayload) {
    return this.imageService.delete(token);
  }

  @AdminAuth(10)
  @Post("admin")
  @UseInterceptors(FileInterceptor("image"))
  async uploadAdmin(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { id?: number },
  ) {
    return this.imageService.updateAdmin({ id: Number(body?.id), file });
  }

  @AdminAuth(10)
  @Delete("admin")
  deleteAdmin(@Body() body: { id?: number }) {
    return this.imageService.deleteAdmin(body?.id);
  }
}
