import { FindAllPartDto } from "@utils/class";
import { IsIn, IsOptional } from "class-validator";

type TByFields = "createdAt" | "id" | "user" | "request";
const byFields: TByFields[] = ["user", "request", "createdAt", "id"];

export class FindAllRequestFriends extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
