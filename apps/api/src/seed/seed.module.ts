import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemberEntity, AccountEntity } from '@app/database';
import { SeedService } from './seed.service';

@Module({
  imports: [TypeOrmModule.forFeature([MemberEntity, AccountEntity])],
  providers: [SeedService],
  exports: [SeedService],
})
export class SeedModule {}
