/**
 * TypeORM DataSource for CLI migrations (`migration:generate`, `migration:run`).
 *
 * Mirrors the runtime configuration in libs/database/database.module.ts so that
 * generated migrations are guaranteed to match the entities the app boots with.
 * Path aliases are avoided here so the plain `typeorm` CLI can load this file.
 */
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

dotenv.config({ path: '.env' });

import { MemberEntity } from '../libs/database/src/entities/member.entity.ts';
import { AccountEntity } from '../libs/database/src/entities/account.entity.ts';
import { JournalEntryEntity } from '../libs/database/src/entities/journal-entry.entity.ts';
import { LedgerPostingEntity } from '../libs/database/src/entities/ledger-posting.entity.ts';
import { LoanApplicationEntity } from '../libs/database/src/entities/loan-application.entity.ts';
import { LoanScheduleEntity } from '../libs/database/src/entities/loan-schedule.entity.ts';
import { GuarantorAllocationEntity } from '../libs/database/src/entities/guarantor-allocation.entity.ts';
import { LoanProductEntity } from '../libs/database/src/entities/loan-product.entity.ts';
import { ShareHoldingEntity } from '../libs/database/src/entities/share-holding.entity.ts';
import { DocumentAttachmentEntity } from '../libs/database/src/entities/document-attachment.entity.ts';
import { AuditLogEntity } from '../libs/database/src/entities/audit-log.entity.ts';
import { BankTransactionEntity } from '../libs/database/src/entities/bank-transaction.entity.ts';
import { ChartOfAccountEntity } from '../libs/database/src/entities/chart-of-account.entity.ts';
import { ReportConfigEntity } from '../libs/database/src/entities/report-config.entity.ts';
import { SmsTemplateEntity } from '../libs/database/src/entities/sms-template.entity.ts';
import { NotificationEntity } from '../libs/database/src/entities/notification.entity.ts';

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

export default new DataSource({
  type: 'better-sqlite3',
  database: process.env.DB_DATABASE_FILE || 'gebrher_sacco.sqlite',
  entities,
  migrations: ['libs/database/src/migrations/*.ts'],
  logging: false,
});
