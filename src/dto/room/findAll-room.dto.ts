import { IsOptional, IsIn } from "class-validator";

import { FindAllPartDto } from "@utils/class";

type TByFields =
  | "id"
  | "createdAt"
  | "creator"
  | "count"
  | "category"
  | "translation"
  | "language"
  | "close"
  | "status";

const byFields: TByFields[] = [
  "id",
  "createdAt",
  "creator",
  "count",
  "category",
  "translation",
  "close",
  "status",
  "language",
];

export class FindAllRoomDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
