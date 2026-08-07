import { Module } from '@nestjs/common';
import { SavingsRulesService } from './services/savings-rules.service';
import { LoanEligibilityService } from './services/loan-eligibility.service';
import { GuarantorRulesService } from './services/guarantor-rules.service';

@Module({
  providers: [SavingsRulesService, LoanEligibilityService, GuarantorRulesService],
  exports: [SavingsRulesService, LoanEligibilityService, GuarantorRulesService],
})
export class BusinessRulesModule {}
