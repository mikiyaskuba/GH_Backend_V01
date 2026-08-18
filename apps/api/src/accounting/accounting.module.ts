import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AccountEntity,
  ChartOfAccountEntity,
  JournalEntryEntity,
  LedgerPostingEntity,
  BankTransactionEntity,
} from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { ReportsModule } from '../reports/reports.module';
import { AccountingService } from './accounting.service';
import { AccountingController } from './accounting.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AccountEntity,
      ChartOfAccountEntity,
      JournalEntryEntity,
      LedgerPostingEntity,
      BankTransactionEntity,
    ]),
    CoreLedgerModule,
    ReportsModule,
  ],
  controllers: [AccountingController],
  providers: [AccountingService],
  exports: [AccountingService],
})
export class AccountingModule {}
