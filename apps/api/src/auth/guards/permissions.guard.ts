import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  MemberEntity,
  MemberRole,
  ROLE_PERMISSIONS,
  SaccoPermission,
} from '@app/database';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

/**
 * PermissionsGuard — enforces capability-driven permissions (Phase 3).
 *
 * The backend is the security boundary: routes annotated with
 * `@RequirePermissions(...)` only pass when the authenticated user's role holds
 * EVERY required permission in the single `ROLE_PERMISSIONS` matrix. The
 * frontend `can(permission)` mirror is usability only.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<SaccoPermission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest();
    const user: MemberEntity | undefined = request.user;

    if (!user) {
      throw new ForbiddenException('Authentication required to check permissions.');
    }

    const granted = ROLE_PERMISSIONS[user.role as MemberRole] ?? [];
    const missing = required.filter((p) => !granted.includes(p));

    if (missing.length > 0) {
      throw new ForbiddenException(
        `This action requires the following permission(s): ${missing.join(', ')}.`,
      );
    }

    return true;
  }
}
