import {
  Controller,
  Post,
  Get,
  Put,
  Body,
  Param,
  Query,
  ValidationPipe,
  UsePipes,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ShareService } from './share.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole, AccountType } from '@app/database';

@ApiTags('shares')
@Controller('shares')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class ShareController {
  constructor(private readonly shareService: ShareService) {}

  /**
   * Record purchase of additional shares (SS-009).
   */
  @Post('purchase')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.CASHIER, MemberRole.MEMBER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Purchase additional shares', description: 'SS-009.' })
  @ApiResponse({ status: 201, description: 'Share purchase recorded' })
  @ApiResponse({ status: 403, description: 'Members can only purchase shares for their own account' })
  async purchaseShares(
    @Body() body: { memberCode: string; numberOfShares: number; paymentSourceAccountType?: AccountType },
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (currentUser.role === MemberRole.MEMBER && currentUser.memberCode !== body.memberCode) {
      throw new ForbiddenException('You can only purchase shares for your own account.');
    }
    return this.shareService.purchaseShares(body);
  }

  /**
   * Get member share certificates & total balance (SS-009).
   */
  @Get('member/:memberCode')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get member share certificates and total balance', description: 'SS-009.' })
  @ApiResponse({ status: 200, description: 'Share certificates and balance' })
  @ApiResponse({ status: 403, description: 'Members can only view their own share certificates' })
  async getMemberShares(
    @Param('memberCode') memberCode: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (currentUser.role === MemberRole.MEMBER && currentUser.memberCode !== memberCode) {
      throw new ForbiddenException('You can only view your own share certificates.');
    }
    return this.shareService.getMemberShares(memberCode);
  }

  /**
   * Generate AACUSCB regulatory share register report (SS-013).
   */
  @Get('register')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.MANAGER, MemberRole.ACCOUNTANT, MemberRole.AUDITOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Generate AACUSCB regulatory share register report', description: 'SS-013.' })
  @ApiResponse({ status: 200, description: 'Share register report' })
  async getShareRegister() {
    return this.shareService.getShareRegisterReport();
  }

  /**
   * Automate annual dividend calculation (SS-011).
   */
  @Post('dividend/calculate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.MANAGER, MemberRole.ACCOUNTANT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Calculate annual dividends', description: 'SS-011.' })
  @ApiResponse({ status: 201, description: 'Dividend calculation result' })
  async calculateDividends(@Body() body: { totalProfitToDistribute: string | number }) {
    return this.shareService.calculateAnnualDividends(body.totalProfitToDistribute);
  }

  /**
   * List all share holdings with filters (SS-013).
   */
  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.ACCOUNTANT, MemberRole.AUDITOR, MemberRole.LOAN_OFFICER, MemberRole.CASHIER, MemberRole.STAFF)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List share holdings with filters', description: 'SS-013.' })
  @ApiResponse({ status: 200, description: 'Paginated share holding list' })
  async listShares(
    @Query('memberCode') memberCode?: string,
    @Query('certificateNumber') certificateNumber?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.shareService.listShares({
      memberCode,
      certificateNumber,
      dateFrom,
      dateTo,
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
    });
  }

  /**
   * Get a single share holding by id.
   */
  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get a single share holding by id' })
  @ApiResponse({ status: 200, description: 'Share holding detail' })
  @ApiResponse({ status: 404, description: 'Share holding not found' })
  async getShareHolding(@Param('id') id: string) {
    return this.shareService.getShareHolding(id);
  }

  /**
   * Printable digital share certificate (SS-009).
   */
  @Get(':id/certificate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Generate digital share certificate data', description: 'SS-009.' })
  @ApiResponse({ status: 200, description: 'Certificate data for printing' })
  async getCertificate(@Param('id') id: string) {
    return this.shareService.getCertificate(id);
  }

  /**
   * Redeem a share holding (SC-UD-001, R-14).
   */
  @Put(':id/redeem')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.ACCOUNTANT, MemberRole.STAFF)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Redeem a share holding',
    description: 'SC-UD-001. Requires zero outstanding loan balance (R-14); posts reversal GL entry.',
  })
  @ApiResponse({ status: 200, description: 'Share holding redeemed' })
  @ApiResponse({ status: 422, description: 'Outstanding loan balance > 0' })
  @ApiResponse({ status: 409, description: 'Already redeemed' })
  async redeemShares(
    @Param('id') id: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.shareService.redeemShares(id, { id: currentUser.id, role: currentUser.role });
  }
}
