import { IsOptional, IsString, Length, Matches, MinLength } from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";

export class GuestDto {
  @IsString({ message: errorMessageValidation.type("Username", "string") })
  @Matches(/^[\p{L}\p{N}_-]{3,16}$/u, {
    message: errorMessageValidation.guestName,
  })
  username: string;

  /** Secret issued on the first visit; proves the guest is the same person. */
  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Guest key", "string") })
  @Length(32, 128, { message: errorMessageValidation.incorrect("guest key") })
  guestKey?: string;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Color", "string") })
  @MinLength(7, { message: errorMessageValidation.min("Color", 7) })
  color?: string;
}
