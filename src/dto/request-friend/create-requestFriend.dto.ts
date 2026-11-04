import { IsNotEmpty, IsNumber } from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";

export class CreateRequestFriendDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("user") })
  @IsNumber({}, { message: errorMessageValidation.type("user", "number") })
  user: number;

  @IsNotEmpty({ message: errorMessageValidation.empty("request") })
  @IsNumber({}, { message: errorMessageValidation.type("request", "number") })
  request: number;
}
