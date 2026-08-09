import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { DepositController } from './deposit.controller';
import { DepositService } from './deposit.service';
import { VerifyEtService } from './verify-et.service';
import { DepositRequestEntity } from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';

@Module({
  imports: [
    TypeOrmModule.forFeature([DepositRequestEntity]),
    HttpModule,
    CoreLedgerModule
  ],
  controllers: [DepositController], // <-- Crucial for routing to work
  providers: [DepositService, VerifyEtService],
})
export class DepositModule {}