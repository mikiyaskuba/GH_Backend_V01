import { Module } from '@nestjs/common';
import { DatabaseModule } from '@app/database';
import { CoreLedgerService } from './core-ledger.service';

@Module({
  imports: [DatabaseModule],
  providers: [CoreLedgerService],
  exports: [CoreLedgerService],
})
export class CoreLedgerModule {}