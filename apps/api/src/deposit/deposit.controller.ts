import { Controller, Post, Body, UseGuards, Req } from '@nestjs/common';
import { DepositService } from './deposit.service';
import { VerifyEtService } from './verify-et.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Controller('deposits')
export class DepositController {
  constructor(
    private readonly depositService: DepositService,
    private readonly verifyEtService: VerifyEtService, // Injected for testing
  ) {}

  // ─── 1. ISOLATED TEST ENDPOINT (No DB, No Ledger, No Auth required) ───
  @Post('test-verify')
  async testVerifyEtOnly(
    @Body('amount') amount: string, 
    @Body('bankReference') bankReference: string,
    @Body('bank') bank: string = 'telebirr'
  ) {
    const isValid = await this.verifyEtService.validateTransaction(bankReference, amount, bank);
    return {
      message: isValid ? 'Transaction verified successfully via Verify.ET!' : 'Transaction verification failed.',
      isValid,
      testedReference: bankReference,
      testedAmount: amount
    };
  }

  // ─── 2. THE REAL PRODUCTION ENDPOINT ───
  @Post('initiate')
  @UseGuards(JwtAuthGuard)
  async initiateDeposit(
    @Req() req: any, 
    @Body('amount') amount: string, 
    @Body('bankReference') bankReference: string
  ) {
    const memberId = req.user.id; 
    return this.depositService.initiateDeposit(memberId, amount, bankReference);
  }
}