import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from '@app/database';
import { CommonModule } from './common/common.module';
import { AuditInterceptor } from './common/audit/audit.interceptor';
import { CoreLedgerModule } from '@app/core-ledger';
import { BusinessRulesModule } from '@app/business-rules';
import { AuthModule } from './auth/auth.module';
import { MemberModule } from './member/member.module';
import { LoanModule } from './loan/loan.module';
import { CronModule } from './cron/cron.module';
import { ReportsModule } from './reports/reports.module';
import { SavingsModule } from './savings/savings.module';
import { ShareModule } from './share/share.module';
import { AccountingModule } from './accounting/accounting.module';
import { NotificationsModule } from './notifications/notifications.module';
import { UsersModule } from './users/users.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { SeedModule } from './seed/seed.module';

@ApiTags('health')
@Controller()
class HealthController {
  @Get()
  @ApiOperation({ summary: 'API root health check' })
  healthRoot() {
    return { status: 'ok', service: 'gebrher-sacco-api', version: '1.0.0' };
  }

  @Get('healthz')
  @ApiOperation({ summary: 'Liveness probe' })
  healthz() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('health')
  @ApiOperation({ summary: 'Readiness probe' })
  health() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    CoreLedgerModule,
    BusinessRulesModule,
    AuthModule,
    MemberModule,
    LoanModule,
    CronModule,
    ReportsModule,
    SavingsModule,
    ShareModule,
    AccountingModule,
    NotificationsModule,
    UsersModule,
    SeedModule,
    DashboardModule,
  ],
  controllers: [HealthController],
  providers: [
    // Phase 0: capture every financial mutation into the audit log
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
