// ledger-posting.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { JournalEntryEntity } from './journal-entry.entity';
import { AccountEntity } from './account.entity';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('ledger_postings')
export class LedgerPostingEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => JournalEntryEntity, (journal) => journal.postings, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'journal_entry_id' })
  journalEntry: JournalEntryEntity;

  @ManyToOne(() => AccountEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'account_id' })
  account: AccountEntity;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    transformer: new BigNumberTransformer(),
  })
  amount: BigNumber;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}