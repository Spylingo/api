import { IsNotEmpty, IsNumber } from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";

export class CreateFriendDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("user") })
  @IsNumber({}, { message: errorMessageValidation.type("user", "number") })
  user: number;

  @IsNotEmpty({ message: errorMessageValidation.empty("friend") })
  @IsNumber({}, { message: errorMessageValidation.type("friend", "number") })
  friend: number;
}
