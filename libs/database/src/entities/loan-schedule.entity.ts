import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { LoanApplicationEntity } from './loan-application.entity';
import { LoanScheduleStatus } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('loan_schedules')
export class LoanScheduleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => LoanApplicationEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'loan_application_id' })
  loanApplication: LoanApplicationEntity;

  @Column({ type: 'int' })
  installmentNumber: number;

  @Column({ type: 'date' })
  dueDate: Date;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    transformer: new BigNumberTransformer(),
  })
  principalDue: BigNumber;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    transformer: new BigNumberTransformer(),
  })
  interestDue: BigNumber;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    transformer: new BigNumberTransformer(),
  })
  totalDue: BigNumber;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    default: '0.0000',
    transformer: new BigNumberTransformer(),
  })
  paidAmount: BigNumber;

  @Column({
    type: 'enum',
    enum: LoanScheduleStatus,
    default: LoanScheduleStatus.UNPAID,
  })
  status: LoanScheduleStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
