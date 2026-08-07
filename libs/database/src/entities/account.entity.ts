import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn } from 'typeorm';
import { MemberEntity } from './member.entity';
import { AccountType } from '../enums/sacco-domain.enum';

@Entity('accounts')
export class AccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MemberEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'member_id' })
  member: MemberEntity;

  @Column({ unique: true, length: 30 })
  accountNumber: string;

  @Column({ type: 'enum', enum: AccountType })
  accountType: AccountType;

  @Column({ type: 'boolean', default: false })
  isLocked: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}