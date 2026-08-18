import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccountType, ChartOfAccountType, MemberRole, ReconciliationStatus } from '@app/database';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AccountingService } from './accounting.service';

const FINANCE_ROLES = [
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.ACCOUNTANT,
  MemberRole.MANAGER,
];

const FINANCE_READ_ROLES = [
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.ACCOUNTANT,
  MemberRole.MANAGER,
  MemberRole.AUDITOR,
];

@ApiTags('accounting')
@Controller('accounting')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AccountingController {
  constructor(private readonly accountingService: AccountingService) {}

  // ── Chart of Accounts (SS-040) ────────────────────────────────────────────

  @Post('chart-of-accounts')
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.ACCOUNTANT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a chart of account', description: 'SS-040.' })
  @ApiResponse({ status: 201, description: 'Chart of account created' })
  @ApiResponse({ status: 409, description: 'Duplicate account code' })
  async createCoA(
    @Body()
    body: {
      code: string;
      name: string;
      accountType: ChartOfAccountType;
      parentCode?: string;
      description?: string;
    },
  ) {
    return this.accountingService.createCoA(body);
  }

  @Get('chart-of-accounts')
  @Roles(...FINANCE_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'List chart of accounts (tree-structured by type)',
    description: 'SS-040.',
  })
  @ApiResponse({ status: 200, description: 'Chart of accounts list' })
  async listCoA() {
    return this.accountingService.listCoA();
  }

  @Put('chart-of-accounts/:id')
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.ACCOUNTANT)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update a chart of account',
    description: 'SS-040. Accounts with posted history can only be deactivated.',
  })
  @ApiResponse({ status: 200, description: 'Chart of account updated' })
  async updateCoA(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      accountType?: ChartOfAccountType;
      parentCode?: string;
      description?: string;
    },
  ) {
    return this.accountingService.updateCoA(id, body);
  }

  @Put('chart-of-accounts/:id/deactivate')
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.ACCOUNTANT)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Deactivate a chart of account',
    description: 'SS-040. Hard delete FORBIDDEN.',
  })
  @ApiResponse({ status: 200, description: 'Chart of account deactivated' })
  async deactivateCoA(@Param('id') id: string) {
    return this.accountingService.deactivateCoA(id);
  }

  // ── Journal entries (SS-039) ──────────────────────────────────────────────

  @Get('journal-entries')
  @Roles(...FINANCE_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List journal entries with filters', description: 'SS-039.' })
  @ApiResponse({ status: 200, description: 'Paginated journal entry list' })
  async listJournalEntries(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('accountType') accountType?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.accountingService.listJournalEntries({
      dateFrom,
      dateTo,
      accountType,
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
    });
  }

  // ── Statements (SS-043) ───────────────────────────────────────────────────

  @Get('trial-balance')
  @Roles(...FINANCE_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Trial balance report', description: 'SS-039. Zero-sum verification.' })
  @ApiResponse({ status: 200, description: 'Trial balance' })
  async getTrialBalance() {
    return this.accountingService.getTrialBalance();
  }

  @Get('statements/:type')
  @Roles(...FINANCE_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Financial statement (balance-sheet | income-statement | cash-flow)',
    description: 'SS-043.',
  })
  @ApiResponse({ status: 200, description: 'Financial statement' })
  async getStatement(
    @Param('type') type: 'balance-sheet' | 'income-statement' | 'cash-flow',
  ) {
    return this.accountingService.getStatement(type);
  }

  // ── Reconciliation (SS-041) ───────────────────────────────────────────────

  @Post('reconciliation')
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.ACCOUNTANT)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Import bank statement and auto-match transactions',
    description: 'SS-041. Matches by amount + date (±3 days) against ledger postings.',
  })
  @ApiResponse({ status: 201, description: 'Reconciliation result with matched/unmatched counts' })
  async reconcileBank(
    @Body()
    body: {
      bankAccountType: AccountType;
      bankAccountNumber: string;
      transactions: Array<{ bankReference: string; transactionDate: string; amount: string; description?: string }>;
    },
  ) {
    return this.accountingService.reconcileBank(body);
  }

  @Get('reconciliation')
  @Roles(...FINANCE_READ_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List bank reconciliation transactions', description: 'SS-041.' })
  @ApiResponse({ status: 200, description: 'Bank transactions with match status' })
  async listReconciliation(
    @Query('bankAccountType') bankAccountType?: AccountType,
    @Query('status') status?: ReconciliationStatus,
  ) {
    return this.accountingService.listReconciliation({ bankAccountType, status });
  }
}
