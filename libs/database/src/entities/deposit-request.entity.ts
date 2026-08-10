import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne } from 'typeorm';
import { MemberEntity } from './member.entity';

export enum DepositStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
  POSTED = 'POSTED' // Successfully written to the core-ledger
}

@Entity('deposit_requests')
export class DepositRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MemberEntity)
  member: MemberEntity;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  @Column({ unique: true })
  bankReference: string; // The transaction ID from CBE, Telebirr, etc.

  @Column({ type: 'enum', enum: DepositStatus, default: DepositStatus.PENDING })
  status: DepositStatus;

  @CreateDateColumn()
  createdAt: Date;
}