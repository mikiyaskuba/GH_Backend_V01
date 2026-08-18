import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemberEntity, AuditLogEntity } from '@app/database';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';

@Module({
  imports: [TypeOrmModule.forFeature([MemberEntity, AuditLogEntity])],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
