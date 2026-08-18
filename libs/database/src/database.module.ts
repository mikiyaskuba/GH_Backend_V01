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
];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService): TypeOrmModuleOptions => {
        const dbType = configService.get<string>('DB_TYPE', 'sqlite');
        if (dbType === 'postgres') {
          return {
            type: 'postgres',
            host: configService.get<string>('DB_HOST', 'localhost'),
            port: configService.get<number>('DB_PORT', 5432),
            username: configService.get<string>('DB_USERNAME', 'gebrher_admin'),
            password: configService.get<string>('DB_PASSWORD', 'GebrherSecure2026!'),
            database: configService.get<string>('DB_DATABASE', 'gebrher_sacco_db'),
            entities,
            synchronize: true,
            logging: ['error', 'warn'],
          };
        }
        return {
          type: 'better-sqlite3',
          database: configService.get<string>('DB_DATABASE_FILE', 'gebrher_sacco.sqlite'),
          entities,
          synchronize: true,
          logging: ['error', 'warn'],
        };
      },
    }),
    TypeOrmModule.forFeature(entities),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
