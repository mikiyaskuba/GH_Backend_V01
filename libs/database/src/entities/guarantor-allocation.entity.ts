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
import { MemberEntity } from './member.entity';
import { GuarantorAllocationStatus } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('guarantor_allocations')
export class GuarantorAllocationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => LoanApplicationEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'loan_application_id' })
  loanApplication: LoanApplicationEntity;

  @ManyToOne(() => MemberEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'guarantor_member_id' })
  guarantorMember: MemberEntity;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 4,
    transformer: new BigNumberTransformer(),
  })
  lockedAmount: BigNumber;

  @Column({
    type: 'enum',
    enum: GuarantorAllocationStatus,
    default: GuarantorAllocationStatus.ACTIVE,
  })
  status: GuarantorAllocationStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
