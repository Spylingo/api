import { HttpException, HttpStatus } from "@nestjs/common";

import { TEAM_COLORS } from "@utils/constance/teamColors";
import { errorMessageValidation } from "@utils/constance/errors";

/**
 * Colors for `count` teams: the requested ones when given (validated against
 * the palette), otherwise the first `count` palette colors in order.
 */
export const pickTeamColors = (count: number, requested?: string[]): string[] => {
  if (requested?.length) {
    const unique = new Set(requested);
    if (
      unique.size !== count ||
      requested.length !== count ||
      requested.some((c) => !(TEAM_COLORS as readonly string[]).includes(c))
    ) {
      throw new HttpException(
        errorMessageValidation.type("Team colors", "unique palette colors"),
        HttpStatus.BAD_REQUEST,
      );
    }
    return requested;
  }

  return [...TEAM_COLORS].slice(0, count) as string[];
};
