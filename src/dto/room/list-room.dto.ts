import { IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export const ROOM_SORTS = ["occupancy", "alphabetical", "creator", "access"] as const;

const flag = ["true", "false"];

export class ListRoomDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  search?: string;

  @IsOptional()
  @IsIn(ROOM_SORTS as unknown as string[])
  sort?: (typeof ROOM_SORTS)[number];

  @IsOptional()
  @IsIn(["asc", "desc"])
  order?: "asc" | "desc";

  @IsOptional()
  @IsIn(flag)
  onlyOpen?: string;

  @IsOptional()
  @IsIn(flag)
  onlyFree?: string;

  @IsOptional()
  @IsIn(flag)
  onlyFriends?: string;

  @IsOptional()
  @Matches(/^[0-9]+$/)
  languageId?: string;

  @IsOptional()
  @Matches(/^[0-9]+$/)
  countWords?: string;

  @IsOptional()
  @Matches(/^[0-9]+$/)
  categoryId?: string;

  @IsOptional()
  @Matches(/^[0-9]+$/)
  page?: string;

  @IsOptional()
  @IsIn(["10", "25", "50"])
  limit?: string;
}
