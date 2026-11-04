import { FindAllPartDto } from "@utils/class";
import { IsIn, IsOptional } from "class-validator";

type TByFields = "createdAt" | "id" | "request";
const byFields: TByFields[] = ["request", "createdAt", "id"];

export class FindAllRequestFriendsUser extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
