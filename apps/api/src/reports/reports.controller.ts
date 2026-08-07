import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole } from '@app/database';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  /**
   * GET /api/v1/reports/balance-sheet
   * Aggregated Assets, Liabilities, and Equity from ledger balances.
   * STAFF and ADMIN only.
   */
  @Get('balance-sheet')
  @Roles(MemberRole.STAFF, MemberRole.ADMIN)
  async getBalanceSheet() {
    return this.reportsService.getBalanceSheet();
  }

  /**
   * GET /api/v1/reports/trial-balance
   * Global double-entry zero-sum verification.
   * ADMIN only (sensitive internal audit data).
   */
  @Get('trial-balance')
  @Roles(MemberRole.ADMIN)
  async getTrialBalance() {
    return this.reportsService.getTrialBalance();
  }

  /**
   * GET /api/v1/reports/member-statement/:memberCode
   * Chronological transaction history for a member.
   * - STAFF and ADMIN can view any member's statement.
   * - MEMBERs can only view their own statement.
   */
  @Get('member-statement/:memberCode')
  async getMemberStatement(
    @Param('memberCode') memberCode: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    // Members are scoped to their own statement
    if (
      currentUser.role === MemberRole.MEMBER &&
      currentUser.memberCode !== memberCode
    ) {
      // Return only the requesting member's statement, ignoring the param
      return this.reportsService.getMemberStatement(currentUser.memberCode);
    }
    return this.reportsService.getMemberStatement(memberCode);
  }
}
