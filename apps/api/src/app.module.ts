import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from '@app/database';
import { CoreLedgerModule } from '@app/core-ledger';
import { BusinessRulesModule } from '@app/business-rules';
import { AuthModule } from './auth/auth.module';
import { MemberModule } from './member/member.module';
import { LoanModule } from './loan/loan.module';
import { CronModule } from './cron/cron.module';
import { ReportsModule } from './reports/reports.module';
import { Controller, Get } from '@nestjs/common';

import { SeedModule } from './seed/seed.module';

@Controller()
class HealthController {
  @Get()
  healthRoot() {
    return { status: 'ok', service: 'gebrher-sacco-api', version: '1.0.0' };
  }

  @Get('healthz')
  healthz() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('health')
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
    SeedModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
