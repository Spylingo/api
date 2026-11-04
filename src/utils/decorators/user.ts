import { createParamDecorator, ExecutionContext } from "@nestjs/common";

import { AuthPayload } from "@utils/auth";

/** The signed-in user; only set on routes protected by `@Auth(level)`. */
export const AuthUser = createParamDecorator(
  (_, ctx: ExecutionContext): AuthPayload => ctx.switchToHttp().getRequest().auth,
);
