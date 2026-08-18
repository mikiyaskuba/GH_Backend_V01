import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  MemberEntity,
  AccountEntity,
  ShareHoldingEntity,
  DocumentAttachmentEntity,
  AuditLogEntity,
} from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { MemberService } from './member.service';
import { MemberController } from './member.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MemberEntity,
      AccountEntity,
      ShareHoldingEntity,
      DocumentAttachmentEntity,
      AuditLogEntity,
    ]),
    CoreLedgerModule,
  ],
  controllers: [MemberController],
  providers: [MemberService],
  exports: [MemberService],
})
export class MemberModule {}