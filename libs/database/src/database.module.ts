import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { MemberEntity } from './entities/member.entity';
import { AccountEntity } from './entities/account.entity';
import { JournalEntryEntity } from './entities/journal-entry.entity';
import { LedgerPostingEntity } from './entities/ledger-posting.entity';
import { LoanApplicationEntity } from './entities/loan-application.entity';
import { LoanScheduleEntity } from './entities/loan-schedule.entity';
import { GuarantorAllocationEntity } from './entities/guarantor-allocation.entity';
import { LoanProductEntity } from './entities/loan-product.entity';
import { ShareHoldingEntity } from './entities/share-holding.entity';
import { DocumentAttachmentEntity } from './entities/document-attachment.entity';
import { AuditLogEntity } from './entities/audit-log.entity';
import { BankTransactionEntity } from './entities/bank-transaction.entity';
import { ChartOfAccountEntity } from './entities/chart-of-account.entity';
import { ReportConfigEntity } from './entities/report-config.entity';
import { SmsTemplateEntity } from './entities/sms-template.entity';
import { NotificationEntity } from './entities/notification.entity';
import { InitialSchema1787002579318 } from './migrations/1787002579318-InitialSchema';

const entities = [
  MemberEntity,
  AccountEntity,
  JournalEntryEntity,
  LedgerPostingEntity,
  LoanApplicationEntity,
  LoanScheduleEntity,
  GuarantorAllocationEntity,
  LoanProductEntity,
  ShareHoldingEntity,
  DocumentAttachmentEntity,
  AuditLogEntity,
  BankTransactionEntity,
  ChartOfAccountEntity,
  ReportConfigEntity,
  SmsTemplateEntity,
  NotificationEntity,
];

/**
 * TypeORM migrations, auto-run on startup (Phase 0).
 *
 * `synchronize` is DISABLED; schema changes are applied exclusively through
 * these migrations (migrationsRun: true). New migrations must be generated
 * with the TypeORM CLI against `apps/api/typeorm-data-source.ts` and appended
 * to this array.
 */
const migrations = [InitialSchema1787002579318];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService): TypeOrmModuleOptions => {
        const dbType = configService.get<string>('DB_TYPE', 'sqlite');
        const synchronize = configService.get<boolean>('DB_SYNCHRONIZE', false);
        if (dbType === 'postgres') {
          const password = configService.get<string>('DB_PASSWORD');
          if (!password) {
            throw new Error("Database password (DB_PASSWORD) is required in PostgreSQL mode.");
          }
          return {
            type: 'postgres',
            host: configService.get<string>('DB_HOST', 'localhost'),
            port: configService.get<number>('DB_PORT', 5432),
            username: configService.get<string>('DB_USERNAME', 'gebrher_admin'),
            password,
            database: configService.get<string>('DB_DATABASE', 'gebrher_sacco_db'),
            entities,
            migrations,
            migrationsRun: true,
            synchronize,
            logging: ['error', 'warn'],
          };
        }
        return {
          type: 'better-sqlite3',
          database: configService.get<string>('DB_DATABASE_FILE', 'gebrher_sacco.sqlite'),
          entities,
          migrations,
          migrationsRun: true,
          synchronize,
          logging: ['error', 'warn'],
        };
      },
    }),
    TypeOrmModule.forFeature(entities),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
