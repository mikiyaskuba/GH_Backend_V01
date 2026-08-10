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
import { DepositModule } from './deposit/deposit.module';
@Controller()
class HealthController {
  @Get()
  health() {
    return { status: 'ok', service: 'gebrher-sacco-api', version: '1.0.0' };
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
    DepositModule
  ],
  controllers: [HealthController],
})
export class AppModule {}
