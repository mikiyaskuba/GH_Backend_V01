import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole, ReportConfigType } from '@app/database';

const REPORT_READ_ROLES = [
  MemberRole.STAFF,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.COMMITTEE_CHAIR,
  MemberRole.ACCOUNTANT,
  MemberRole.AUDITOR,
  MemberRole.LOAN_OFFICER,
];

@ApiTags('reports')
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
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Balance sheet report',
    description: 'Aggregated Assets, Liabilities, and Equity from ledger balances. STAFF and ADMIN only.',
  })
  @ApiResponse({ status: 200, description: 'Balance sheet (assets, liabilities, equity)' })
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
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Trial balance report',
    description: 'Global double-entry zero-sum verification. ADMIN only (sensitive internal audit data).',
  })
  @ApiResponse({ status: 200, description: 'Trial balance (debit/credit verification)' })
  async getTrialBalance() {
    return this.reportsService.getTrialBalance();
  }

  /**
   * GET /api/v1/reports/kpis — real-time management dashboard KPIs (SS-047).
   */
  @Get('kpis')
  @Roles(...REPORT_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Management dashboard KPIs',
    description: 'SS-047. Members, savings, loans, PAR, collection rate.',
  })
  @ApiResponse({ status: 200, description: 'Dashboard KPI aggregate' })
  async getKpis() {
    return this.reportsService.getKpis();
  }

  /**
   * GET /api/v1/reports/collection-report?month=YYYY-MM — monthly savings collection (SS-020).
   */
  @Get('collection-report')
  @Roles(...REPORT_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Monthly savings collection report',
    description: 'SS-020. Per-member deposits for a month with running balances.',
  })
  @ApiResponse({ status: 200, description: 'Collection report rows' })
  async getCollectionReport(@Query('month') month?: string) {
    return this.reportsService.getCollectionReport(month);
  }

  // ── Saved report configurations (RPT-C/U/D-001) ───────────────────────────

  @Post('configs')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Save a report configuration', description: 'RPT-C-001.' })
  @ApiResponse({ status: 201, description: 'Report config saved' })
  async createReportConfig(
    @Body() body: { name: string; reportType?: ReportConfigType; filters?: Record<string, unknown>; display?: Record<string, unknown> },
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.reportsService.createReportConfig(currentUser.id, body);
  }

  @Get('configs')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List my report configurations', description: 'RPT-R-001.' })
  @ApiResponse({ status: 200, description: 'Saved report configs for the current user' })
  async listReportConfigs(@CurrentUser() currentUser: MemberEntity) {
    return this.reportsService.listReportConfigs(currentUser.id);
  }

  @Put('configs/:id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a report configuration', description: 'RPT-U-001.' })
  @ApiResponse({ status: 200, description: 'Report config updated' })
  async updateReportConfig(
    @Param('id') id: string,
    @Body() body: { name?: string; filters?: Record<string, unknown>; display?: Record<string, unknown> },
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.reportsService.updateReportConfig(currentUser.id, id, body);
  }

  @Delete('configs/:id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a report configuration', description: 'RPT-D-001.' })
  @ApiResponse({ status: 200, description: 'Report config deleted' })
  async deleteReportConfig(
    @Param('id') id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.reportsService.deleteReportConfig(currentUser.id, id);
  }

  /**
   * GET /api/v1/reports/member-statement/:memberCode
   * Chronological transaction history for a member.
   * - STAFF and ADMIN can view any member's statement.
   * - MEMBERs can only view their own statement.
   */
  @Get('member-statement/:memberCode')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Member statement report' })
  @ApiResponse({ status: 200, description: 'Chronological transaction history for a member' })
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
