import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { AccountType } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

export enum ReconciliationStatus {
  UNRECONCILED = 'UNRECONCILED',
  MATCHED = 'MATCHED',
  DISCREPANCY = 'DISCREPANCY',
}

@Entity('bank_transactions')
export class BankTransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'simple-enum', enum: AccountType })
  bankAccountType: AccountType; // BANK_CBE, BANK_AHADU, BANK_WAGGAGEN

  @Column({ length: 50 })
  bankAccountNumber: string;

  @Column({ length: 100 })
  bankReference: string;

  @Column({ type: 'date' })
  transactionDate: Date;

  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  amount: BigNumber; // positive for deposit, negative for withdrawal

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({
    type: 'simple-enum',
    enum: ReconciliationStatus,
    default: ReconciliationStatus.UNRECONCILED,
  })
  reconciliationStatus: ReconciliationStatus;

  @Column({ length: 100, nullable: true })
  matchedJournalEntryId: string | null;

  @Column({ nullable: true })
  reconciledAt: Date | null;

  @Column({ length: 100, nullable: true })
  reconciledByUserId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
