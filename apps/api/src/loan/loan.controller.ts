import {
  Controller,
  Post,
  Get,
  Body,
  Param,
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
import { MemberEntity, MemberRole } from '@app/database';

@ApiTags('loans')
@Controller('loans')
@UseGuards(JwtAuthGuard, RolesGuard)
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class LoanController {
  constructor(private readonly loanService: LoanService) {}

  /** Submit a new loan application. STAFF/ADMIN only. */
  @Post('apply')
  @Roles(MemberRole.STAFF, MemberRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Submit a new loan application', description: 'STAFF/ADMIN only.' })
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

  /** Disburse an approved loan and generate its amortization schedule. ADMIN only. */
  @Post(':id/disburse')
  @Roles(MemberRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Disburse an approved loan',
    description: 'Disburse an approved loan and generate its amortization schedule. ADMIN only.',
  })
  @ApiResponse({ status: 201, description: 'Loan disbursed with amortization schedule' })
  async disburseLoan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveLoanDto,
  ) {
    return this.loanService.disburseLoan(id, dto);
  }

  /** Record a loan repayment. STAFF/ADMIN only. */
  @Post(':id/repay')
  @Roles(MemberRole.STAFF, MemberRole.ADMIN)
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
}
