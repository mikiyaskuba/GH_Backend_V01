import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemberEntity, AccountEntity, LoanProductEntity, ChartOfAccountEntity } from '@app/database';
import { SeedService } from './seed.service';

@Module({
  imports: [TypeOrmModule.forFeature([MemberEntity, AccountEntity, LoanProductEntity, ChartOfAccountEntity])],
  providers: [SeedService],
  exports: [SeedService],
})
export class SeedModule {}
