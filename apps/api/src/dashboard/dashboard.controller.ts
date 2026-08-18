import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { DashboardService } from './dashboard.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole, SaccoPermission } from '@app/database';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { PermissionsGuard } from '../auth/guards/permissions.guard';

const STAFF_DASHBOARD_ROLES = [
  MemberRole.STAFF,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.COMMITTEE_CHAIR,
  MemberRole.ACCOUNTANT,
  MemberRole.CASHIER,
  MemberRole.LOAN_OFFICER,
  MemberRole.AUDITOR,
];

@ApiTags('dashboard')
@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  /** GET /dashboard/me — self-service stats for the authenticated user. */
  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Self-service dashboard for the authenticated member',
    description:
      'Ledger-derived share count, savings balances per product, active loan balance, and max loan capacity. Scoped to the signed-in member only.',
  })
  @ApiResponse({ status: 200, description: 'Member dashboard stats' })
  async getMyDashboard(@CurrentUser() currentUser: MemberEntity) {
    return this.dashboardService.getMemberDashboard(currentUser.id);
  }

  /** GET /dashboard/staff — back-office KPIs. Staff roles only. */
  @Get('staff')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(...STAFF_DASHBOARD_ROLES)
  @RequirePermissions(SaccoPermission.REPORTS_VIEW)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Back-office dashboard KPIs (staff roles)',
    description:
      'Total members, savings mobilized, loan portfolio, PAR, pending loan workflow counts, and recent registrations. Filtered server-side by role.',
  })
  @ApiResponse({ status: 200, description: 'Staff dashboard KPIs' })
  async getStaffDashboard() {
    return this.dashboardService.getStaffDashboard();
  }
}
