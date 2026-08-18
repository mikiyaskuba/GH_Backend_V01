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
import { LoanProductEntity } from './loan-product.entity';
import { LoanStatus, EmploymentType } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('loan_applications')
export class LoanApplicationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MemberEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'member_id' })
  member: MemberEntity;

  @ManyToOne(() => LoanProductEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'loan_product_id' })
  product: LoanProductEntity | null;

  @Column({ type: 'simple-enum', enum: EmploymentType, default: EmploymentType.EMPLOYED })
  borrowerType: EmploymentType;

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

  // Nullable (no DB default): better-sqlite3 fails to apply defaults on
  // transformer columns (see member.entity recruiterCommission*).
  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  serviceChargeAmount: BigNumber | null;

  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  insuranceAmount: BigNumber | null;

  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  netDisbursedAmount: BigNumber | null;

  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  penaltyAmount: BigNumber | null;

  @Column({ type: 'text', nullable: true })
  appraisalNote: string | null;

  @Column({ length: 100, nullable: true })
  appraisedByUserId: string | null;

  @Column({ nullable: true })
  appraisedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  approvalNote: string | null;

  @Column({ length: 100, nullable: true })
  approvedByUserId: string | null;

  @Column({ nullable: true })
  approvedAt: Date | null;

  @Column({ nullable: true })
  disbursedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
