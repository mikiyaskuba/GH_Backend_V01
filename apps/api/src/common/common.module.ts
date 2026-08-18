import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogEntity } from '@app/database';
import { AuditInterceptor } from './audit/audit.interceptor';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLogEntity])],
  providers: [AuditInterceptor],
  exports: [AuditInterceptor],
})
export class CommonModule {}
