import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AccountEntity,
  LoanApplicationEntity,
  MemberEntity,
  ShareHoldingEntity,
} from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { ReportsModule } from '../reports/reports.module';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MemberEntity,
      AccountEntity,
      ShareHoldingEntity,
      LoanApplicationEntity,
    ]),
    CoreLedgerModule,
    ReportsModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
