import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  ValidateIf,
  IsOptional,
  IsNumber,
  IsIn,
  IsArray,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { passwordRoomRegEx, WORDS_COUNTS } from '@utils/constance';
import { errorMessageValidation } from '@utils/constance/errors';

export class CreateRoomDto {
  @IsOptional()
  @IsArray({ message: errorMessageValidation.type('Team colors', 'array') })
  @IsString({ each: true })
  teamColors?: string[];

  @IsOptional()
  @IsNumber({}, { message: errorMessageValidation.type('Teams count', 'number') })
  @IsIn([2, 3, 4], { message: 'Teams count must be one of: 2, 3, 4' })
  teamsCount?: 2 | 3 | 4;

  @IsNotEmpty({ message: errorMessageValidation.empty('Creator') })
  @IsNumber({}, { message: errorMessageValidation.type('Creator', 'number') })
  creator: number;

  @IsNotEmpty({ message: errorMessageValidation.empty('Count words') })
  @IsNumber({}, { message: errorMessageValidation.type('Count', 'number') })
  @IsIn(WORDS_COUNTS, {
    message: `Count words must be one of: ${WORDS_COUNTS.join(', ')}`,
  })
  countWords: number;

  @IsNotEmpty({ message: errorMessageValidation.empty('Category words') })
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Category words', 'number') },
  )
  categoryWords: number;

  @IsNotEmpty({ message: errorMessageValidation.empty('Language words') })
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Language words', 'number') },
  )
  languageWords: number;

  @ValidateIf((o) => o.translationCard)
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Translation words', 'number') },
  )
  translationWords?: number;

  @IsOptional()
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Time for break', 'number') },
  )
  timeForBreak?: number;

  @IsOptional()
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Time for start', 'number') },
  )
  timeForStart?: number;

  @IsOptional()
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Time for round', 'number') },
  )
  timeForRound?: number;

  @IsOptional()
  @IsNumber(
    {},
    { message: errorMessageValidation.type('Time for guess', 'number') },
  )
  timeForGuess?: number;

  @IsNotEmpty({ message: errorMessageValidation.empty('Translation card') })
  @IsBoolean({
    message: errorMessageValidation.type('Translation card', 'boolean'),
  })
  translationCard: boolean;

  @ValidateIf((o) => o.closeRoom)
  @IsString({ message: errorMessageValidation.type('Password', 'string') })
  @MinLength(4, { message: errorMessageValidation.min('Password', 4) })
  @MaxLength(6, { message: errorMessageValidation.max('Password', 6) })
  @Matches(passwordRoomRegEx, {
    message: errorMessageValidation.passwordRoom,
  })
  password?: string;

  @IsNotEmpty({ message: errorMessageValidation.empty('Close room') })
  @IsBoolean({ message: errorMessageValidation.type('Close room', 'boolean') })
  closeRoom: boolean;
}
