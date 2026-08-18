import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AccountEntity,
  MemberEntity,
  JournalEntryEntity,
  LedgerPostingEntity,
  LoanApplicationEntity,
  LoanScheduleEntity,
  ReportConfigEntity,
} from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AccountEntity,
      MemberEntity,
      JournalEntryEntity,
      LedgerPostingEntity,
      LoanApplicationEntity,
      LoanScheduleEntity,
      ReportConfigEntity,
    ]),
    CoreLedgerModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
