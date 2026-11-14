import { Equals } from "class-validator";
import { CreateUserDto } from "./create-user.dto";

/** Registration / guest upgrade: the 18+ box is mandatory (purchases are for adult accounts only). */
export class RegisterDto extends CreateUserDto {
  @Equals(true, { message: "You must confirm that you are 18 or older" })
  adult: boolean;
}
