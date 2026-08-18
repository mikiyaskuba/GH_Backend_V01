import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountEntity, MemberEntity } from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { SavingsService } from './savings.service';
import { SavingsController } from './savings.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccountEntity, MemberEntity]),
    CoreLedgerModule,
  ],
  controllers: [SavingsController],
  providers: [SavingsService],
  exports: [SavingsService],
})
export class SavingsModule {}
