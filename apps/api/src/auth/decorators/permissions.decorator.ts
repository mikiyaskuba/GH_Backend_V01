import { SetMetadata } from '@nestjs/common';
import { SaccoPermission } from '@app/database';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Declares the capability-driven permissions required to access a route
 * (Phase 3). Enforced by PermissionsGuard. Multiple permissions are AND-ed:
 * the caller must hold every listed permission.
 *
 * Example:
 *   @RequirePermissions(SaccoPermission.LOAN_DISBURSE)
 */
export const RequirePermissions = (...permissions: SaccoPermission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
