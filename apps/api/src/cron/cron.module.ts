import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountEntity } from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { BusinessRulesModule } from '@app/business-rules';
import { QuarterlyInterestService } from './quarterly-interest.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccountEntity]),
    CoreLedgerModule,
    BusinessRulesModule,
  ],
  providers: [QuarterlyInterestService],
  exports: [QuarterlyInterestService],
})
export class CronModule {}
