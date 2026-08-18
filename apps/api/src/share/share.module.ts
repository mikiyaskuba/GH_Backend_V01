import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ShareHoldingEntity, MemberEntity, AccountEntity } from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { ShareService } from './share.service';
import { ShareController } from './share.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([ShareHoldingEntity, MemberEntity, AccountEntity]),
    CoreLedgerModule,
  ],
  controllers: [ShareController],
  providers: [ShareService],
  exports: [ShareService],
})
export class ShareModule {}
