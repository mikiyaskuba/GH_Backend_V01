import {
  Body,
  Controller,
  Post,
  Get,
  Param,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccountType, MemberEntity, MemberRole } from '@app/database';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SavingsService } from './savings.service';
import { DepositDto } from './dto/deposit.dto';

/** Roles that may operate on any member's savings account (not just their own). */
const STAFF_SAVINGS_ROLES = [
  MemberRole.STAFF,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.ACCOUNTANT,
  MemberRole.CASHIER,
];

@ApiTags('savings')
@Controller('savings')
@UseGuards(JwtAuthGuard, RolesGuard)
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class SavingsController {
  constructor(private readonly savingsService: SavingsService) {}

  /**
   * POST /api/v1/savings/deposit
   * Credits the authenticated member's savings account (ledger-posted).
   */
  @Post('deposit')
  @Roles(MemberRole.MEMBER, ...STAFF_SAVINGS_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Deposit into a savings account' })
  @ApiResponse({ status: 201, description: 'Deposit posted to the ledger' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 409, description: 'Duplicate referenceId rejected' })
  async deposit(
    @Body() dto: DepositDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (currentUser.role === MemberRole.MEMBER) {
      if (dto.memberCode && dto.memberCode !== currentUser.memberCode) {
        throw new ForbiddenException('Members may deposit only into their own account.');
      }
    }
    return this.savingsService.depositForMemberCode(
      dto.memberCode ?? currentUser.memberCode,
      dto,
    );
  }

  /**
   * POST /api/v1/savings/accounts — create a savings account (SV-C-001, SS-014).
   */
  @Post('accounts')
  @Roles(...STAFF_SAVINGS_ROLES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Create a savings account for a member',
    description: 'SV-C-001. Member must be ACTIVE; one account per product type.',
  })
  @ApiResponse({ status: 201, description: 'Savings account created' })
  @ApiResponse({ status: 409, description: 'Duplicate account for product type' })
  async createAccount(
    @Body() body: { memberCode: string; productType: AccountType },
  ) {
    return this.savingsService.createAccount(body);
  }

  /**
   * GET /api/v1/savings/accounts?memberId= — list savings accounts.
   * MEMBERs are always scoped to their own accounts.
   */
  @Get('accounts')
  @Roles(MemberRole.MEMBER, ...STAFF_SAVINGS_ROLES, MemberRole.LOAN_OFFICER, MemberRole.AUDITOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List savings accounts', description: 'Members see only their own accounts.' })
  @ApiResponse({ status: 200, description: 'List of savings accounts with balances' })
  async listAccounts(
    @Query('memberId') memberId: string | undefined,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (currentUser.role === MemberRole.MEMBER) {
      return this.savingsService.listAccounts({ memberId: currentUser.id });
    }
    return this.savingsService.listAccounts({ memberId });
  }

  /**
   * GET /api/v1/savings/accounts/:id — single account with live balance.
   */
  @Get('accounts/:id')
  @Roles(MemberRole.MEMBER, ...STAFF_SAVINGS_ROLES, MemberRole.LOAN_OFFICER, MemberRole.AUDITOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get a savings account with live balance' })
  @ApiResponse({ status: 200, description: 'Savings account detail' })
  @ApiResponse({ status: 404, description: 'Account not found' })
  async getAccount(
    @Param('id') id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const account = await this.savingsService.getAccount(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      account.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only view your own savings accounts.');
    }
    return account;
  }

  /**
   * GET /api/v1/savings/accounts/:id/statements — chronological postings (SS-018).
   */
  @Get('accounts/:id/statements')
  @Roles(MemberRole.MEMBER, ...STAFF_SAVINGS_ROLES, MemberRole.LOAN_OFFICER, MemberRole.AUDITOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get account statement with running balance', description: 'SS-018.' })
  @ApiResponse({ status: 200, description: 'Chronological transaction statement' })
  async getStatement(
    @Param('id') id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const account = await this.savingsService.getAccount(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      account.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only view your own statements.');
    }
    return this.savingsService.getAccountStatement(id);
  }

  /**
   * GET /api/v1/savings/accounts/:id/eligibility — loan ceiling (SS-016, R-05).
   */
  @Get('accounts/:id/eligibility')
  @Roles(MemberRole.MEMBER, ...STAFF_SAVINGS_ROLES, MemberRole.LOAN_OFFICER)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Compute loan eligibility (4x total deposits)',
    description: 'SS-016, R-05. Total deposits = savings balances + share value.',
  })
  @ApiResponse({ status: 200, description: 'Loan eligibility calculation' })
  async getEligibility(
    @Param('id') id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const account = await this.savingsService.getAccount(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      account.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only view your own eligibility.');
    }
    return this.savingsService.getEligibility(id);
  }

  /**
   * POST /api/v1/savings/accounts/:id/withdrawals — product-specific withdrawal.
   */
  @Post('accounts/:id/withdrawals')
  @Roles(...STAFF_SAVINGS_ROLES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Withdraw from a savings account',
    description:
      'Product-specific rules: Regular = full-balance exit refund only; Time Deposit = blocked; Voluntary keeps min ETB 100.',
  })
  @ApiResponse({ status: 201, description: 'Withdrawal posted to the ledger' })
  @ApiResponse({ status: 422, description: 'Insufficient balance or restricted product' })
  async withdraw(
    @Param('id') id: string,
    @Body() body: { amount: string; reason?: string },
  ) {
    return this.savingsService.withdraw(id, body);
  }
}
