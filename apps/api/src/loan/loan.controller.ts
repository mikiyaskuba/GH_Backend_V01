import {
  Controller,
  Post,
  Get,
  Put,
  Body,
  Param,
  Query,
  UsePipes,
  ValidationPipe,
  ParseUUIDPipe,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LoanService } from './loan.service';
import { ApplyLoanDto } from './dto/apply-loan.dto';
import { ApproveLoanDto } from './dto/approve-loan.dto';
import { RepayLoanDto } from './dto/repay-loan.dto';
import { RequestLoanDto } from './dto/request-loan.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { LoanStatus, MemberEntity, MemberRole, SaccoPermission } from '@app/database';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

@ApiTags('loans')
@Controller('loans')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class LoanController {
  constructor(private readonly loanService: LoanService) {}

  /** Submit a new loan application on behalf of a member. LOAN_OFFICER/STAFF/ADMIN/SYSTEM_ADMIN. */
  @Post('apply')
  @Roles(MemberRole.LOAN_OFFICER, MemberRole.STAFF, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Submit a new loan application', description: 'LOAN_OFFICER/STAFF/ADMIN/SYSTEM_ADMIN only.' })
  @ApiResponse({ status: 201, description: 'Loan application created' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Insufficient role' })
  async applyForLoan(@Body() dto: ApplyLoanDto) {
    return this.loanService.applyForLoan(dto);
  }

  /**
   * Self-service loan request for mobile members.
   * Creates a SUBMITTED loan application that STAFF/ADMIN will review.
   * Accepts MEMBER role — no guarantor UUID required.
   */
  @Post('request')
  @Roles(MemberRole.MEMBER, MemberRole.STAFF, MemberRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Self-service loan request for mobile members',
    description:
      'Creates a SUBMITTED loan application that STAFF/ADMIN will review. Accepts MEMBER role — no guarantor UUID required.',
  })
  @ApiResponse({ status: 201, description: 'Loan request submitted' })
  async requestLoan(
    @Body() dto: RequestLoanDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.loanService.requestLoan(currentUser.id, dto);
  }

  /** Disburse an approved loan and generate its amortization schedule. ACCOUNTANT/CASHIER/ADMIN/SYSTEM_ADMIN. */
  @Post(':id/disburse')
  @Roles(MemberRole.ACCOUNTANT, MemberRole.CASHIER, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN)
  @RequirePermissions(SaccoPermission.LOAN_DISBURSE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Disburse an approved loan',
    description: 'Disburse an approved loan and generate its amortization schedule. ACCOUNTANT/CASHIER/ADMIN/SYSTEM_ADMIN.',
  })
  @ApiResponse({ status: 201, description: 'Loan disbursed with amortization schedule' })
  async disburseLoan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveLoanDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.loanService.disburseLoan(id, dto, {
      id: currentUser.id,
      role: currentUser.role,
    });
  }

  /** Record a loan repayment. CASHIER/ACCOUNTANT/LOAN_OFFICER/ADMIN/SYSTEM_ADMIN. */
  @Post(':id/repay')
  @Roles(MemberRole.CASHIER, MemberRole.ACCOUNTANT, MemberRole.LOAN_OFFICER, MemberRole.STAFF, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Record a loan repayment', description: 'STAFF/ADMIN only.' })
  @ApiResponse({ status: 201, description: 'Repayment recorded' })
  async repayLoan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RepayLoanDto,
  ) {
    return this.loanService.repayLoan(id, dto);
  }

  /**
   * List loan portfolio with filters (SS-029). Staff roles only.
   * NOTE: declared before @Get(':id') so static paths win route matching.
   */
  @Get()
  @Roles(MemberRole.STAFF, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.COMMITTEE_CHAIR, MemberRole.ACCOUNTANT, MemberRole.AUDITOR, MemberRole.LOAN_OFFICER, MemberRole.CASHIER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List loan portfolio with filters', description: 'SS-029.' })
  @ApiResponse({ status: 200, description: 'Paginated loan portfolio' })
  async listLoans(
    @Query('status') status?: string,
    @Query('productType') productType?: string,
    @Query('memberCode') memberCode?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.loanService.listLoans({
      status: status as LoanStatus | undefined,
      productType,
      memberCode,
      search,
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
    });
  }

  /**
   * Member self-service loan portfolio.
   * Available to any authenticated user, always scoped to their own loans
   * (staff roles also use this endpoint to load their own member record).
   */
  @Get('my')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'List the authenticated member\'s loans',
    description: 'Self-scoped; staff roles may call it to load their own record.',
  })
  async listMyLoans(@CurrentUser() currentUser: MemberEntity) {
    return this.loanService.listLoans({ memberCode: currentUser.memberCode });
  }

  /**
   * GET /loans/:id/repay-quote — repayment breakdown (principal / interest /
   * penalty / total). MEMBERs see their own loans only.
   */
  @Get(':id/repay-quote')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Repayment quote for a loan',
    description:
      'Returns a breakdown of principal, interest, penalty, and total amount due, derived from the amortization schedule.',
  })
  @ApiResponse({ status: 200, description: 'Repayment quote breakdown' })
  @ApiResponse({ status: 403, description: 'Members can only quote their own loans' })
  async getRepaymentQuote(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const loan = await this.loanService.getLoanById(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      loan.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only quote your own loans.');
    }
    return this.loanService.getRepaymentQuote(id);
  }

  /**
   * PAR metrics (SS-036).
   */
  @Get('par-metrics')
  @Roles(MemberRole.STAFF, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.COMMITTEE_CHAIR, MemberRole.ACCOUNTANT, MemberRole.AUDITOR, MemberRole.LOAN_OFFICER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Portfolio-at-Risk metrics', description: 'SS-036. PAR at >30d, >60d, >90d, >180d thresholds.' })
  @ApiResponse({ status: 200, description: 'PAR metrics object' })
  async getParMetrics() {
    return this.loanService.getParMetrics();
  }

  /**
   * Overdue loans list with borrower contacts (SS-037).
   */
  @Get('overdue')
  @Roles(MemberRole.STAFF, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.COMMITTEE_CHAIR, MemberRole.ACCOUNTANT, MemberRole.LOAN_OFFICER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Overdue loans with borrower contact info', description: 'SS-037.' })
  @ApiResponse({ status: 200, description: 'Filterable overdue loan list' })
  async getOverdue(@Query('daysThreshold') daysThreshold?: string) {
    return this.loanService.getOverdueLoans({
      daysThreshold: daysThreshold ? parseInt(daysThreshold, 10) : undefined,
    });
  }

  /**
   * Advance a loan through the stage workflow (SS-022).
   */
  @Put('applications/:id/stage')
  @Roles(MemberRole.STAFF, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.COMMITTEE_CHAIR, MemberRole.LOAN_OFFICER)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Advance loan workflow stage',
    description: 'SS-022. SUBMITTED → VERIFIED → APPRAISED → APPROVED (or REJECTED). Disbursement is a separate endpoint.',
  })
  @ApiResponse({ status: 200, description: 'Loan advanced to the next stage' })
  @ApiResponse({ status: 422, description: 'Invalid stage transition' })
  async advanceStage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { newStage: LoanStatus; comments?: string; approvedAmount?: string },
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.loanService.advanceStage(id, body, {
      id: currentUser.id,
      role: currentUser.role,
    });
  }

  /**
   * Get loan application details.
   * MEMBERs can only view their own loans; STAFF/ADMIN can view any.
   */
  @Get(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get loan application details' })
  @ApiResponse({ status: 200, description: 'Loan details' })
  @ApiResponse({ status: 403, description: 'Members can only view their own loans' })
  @ApiResponse({ status: 404, description: 'Loan not found' })
  async getLoan(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const loan = await this.loanService.getLoanById(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      loan.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only view your own loans.');
    }
    return loan;
  }

  /**
   * Get the full amortization schedule for a loan.
   * MEMBERs can only view their own loans' schedules.
   */
  @Get(':id/schedule')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the full amortization schedule for a loan' })
  @ApiResponse({ status: 200, description: 'Amortization schedule entries' })
  @ApiResponse({ status: 403, description: 'Members can only view their own loan schedule' })
  async getSchedule(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const loan = await this.loanService.getLoanById(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      loan.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only view your own loan schedule.');
    }
    return this.loanService.getLoanSchedule(id);
  }

  /**
   * Get loan repayment history (SS-033). MEMBERs see their own only.
   */
  @Get(':id/repayments')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get loan repayment history', description: 'SS-033.' })
  @ApiResponse({ status: 200, description: 'Chronological payment list with principal/interest split' })
  async getRepayments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    const loan = await this.loanService.getLoanById(id);
    if (
      currentUser.role === MemberRole.MEMBER &&
      loan.member.id !== currentUser.id
    ) {
      throw new ForbiddenException('You can only view your own loan repayments.');
    }
    return this.loanService.getRepaymentHistory(id);
  }
}
