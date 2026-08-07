// journal-entry.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, OneToMany } from 'typeorm';
import { LedgerPostingEntity } from './ledger-posting.entity';

@Entity('journal_entries')
export class JournalEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 100 })
  referenceId: string; // Idempotency reference

  @Column({ type: 'text' })
  narration: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @OneToMany(() => LedgerPostingEntity, (posting) => posting.journalEntry, { cascade: true })
  postings: LedgerPostingEntity[];
}