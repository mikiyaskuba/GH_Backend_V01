import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  MemberEntity,
  AccountEntity,
  LoanApplicationEntity,
  LoanScheduleEntity,
  GuarantorAllocationEntity,
  LoanProductEntity,
  JournalEntryEntity,
} from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { BusinessRulesModule } from '@app/business-rules';
import { LoanService } from './loan.service';
import { LoanController } from './loan.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MemberEntity,
      AccountEntity,
      LoanApplicationEntity,
      LoanScheduleEntity,
      GuarantorAllocationEntity,
      LoanProductEntity,
      JournalEntryEntity,
    ]),
    CoreLedgerModule,
    BusinessRulesModule,
  ],
  controllers: [LoanController],
  providers: [LoanService],
  exports: [LoanService],
})
export class LoanModule {}
