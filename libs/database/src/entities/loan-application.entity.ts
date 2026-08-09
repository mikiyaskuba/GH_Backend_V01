import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { MemberEntity } from './member.entity';
import { LoanStatus } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('loan_applications')
export class LoanApplicationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MemberEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'member_id' })
  member: MemberEntity;

  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  principalAmount: BigNumber;

  /** Annual interest rate, e.g. 0.12 for 12% */
  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  interestRate: BigNumber;

  @Column({ type: 'int' })
  tenureMonths: number;

  @Column({ type: 'simple-enum', enum: LoanStatus, default: LoanStatus.SUBMITTED })
  status: LoanStatus;

  @Column({ type: 'text' })
  purpose: string;

  @Column({ nullable: true })
  disbursedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
