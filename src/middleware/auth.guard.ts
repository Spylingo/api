import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { AuthSessionService } from "@services";

const LEVEL_KEY = "auth:level";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authSession: AuthSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const level =
      this.reflector.getAllAndOverride<number>(LEVEL_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 1;
    const http = context.switchToHttp();
    const request = http.getRequest();

    const auth = await this.authSession.resolve(request, http.getResponse());
    if (!auth) {
      throw new UnauthorizedException("Your session has expired. Please sign in again");
    }
    if (level > auth.sub.level) {
      throw new ForbiddenException("You do not have permission to do this");
    }

    request.auth = auth;
    return true;
  }
}

/** Requires a signed-in user whose type level is at least `level`. */
export const Auth = (level: number) =>
  applyDecorators(SetMetadata(LEVEL_KEY, level), UseGuards(AuthGuard));
