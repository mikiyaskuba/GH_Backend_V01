import {
  Body,
  Controller,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { MemberEntity, MemberRole } from '@app/database';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SavingsService } from './savings.service';
import { DepositDto } from './dto/deposit.dto';

@ApiTags('savings')
@Controller('savings')
@UseGuards(JwtAuthGuard, RolesGuard)
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class SavingsController {
  constructor(private readonly savingsService: SavingsService) {}

  /**
   * POST /api/v1/savings/deposit
   * Credits the authenticated member's savings account (ledger-posted).
   * MEMBERs deposit into their own accounts; STAFF/ADMIN act on behalf of
   * the authenticated member too (no cross-member deposit yet).
   */
  @Post('deposit')
  @Roles(MemberRole.MEMBER, MemberRole.STAFF, MemberRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Deposit into a savings account' })
  @ApiResponse({ status: 201, description: 'Deposit posted to the ledger' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 409, description: 'Duplicate referenceId rejected' })
  async deposit(
    @Body() dto: DepositDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.savingsService.deposit(currentUser.id, dto);
  }
}
