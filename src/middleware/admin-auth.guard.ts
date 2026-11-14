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

import { AdminAuthService } from "@services";

const ADMIN_LEVEL_KEY = "admin-auth:level";

/**
 * Admin panel routes: needs the `admin_session` cookie (set only after the
 * password and the 2FA code). The game login does not open these routes.
 * Every change (non-GET request) is written to the audit log.
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly adminAuth: AdminAuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const level =
      this.reflector.getAllAndOverride<number>(ADMIN_LEVEL_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 2;
    const request = context.switchToHttp().getRequest();

    const auth = await this.adminAuth.resolve(request);
    if (!auth) {
      throw new UnauthorizedException("Your admin session has expired. Please sign in again");
    }
    if (level > auth.sub.level) {
      throw new ForbiddenException("You do not have permission to do this");
    }
    if (request.method !== "GET") {
      await this.adminAuth.log(request, request.method, auth.sub.id, request.originalUrl);
    }

    request.auth = auth;
    return true;
  }
}

/** Requires a 2FA-verified admin session of at least `level` (2 = moderator, 10 = admin). */
export const AdminAuth = (level: number) =>
  applyDecorators(SetMetadata(ADMIN_LEVEL_KEY, level), UseGuards(AdminAuthGuard));
