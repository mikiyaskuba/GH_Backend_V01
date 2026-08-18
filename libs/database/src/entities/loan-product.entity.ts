import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { LoanProductType } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('loan_products')
export class LoanProductEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'simple-enum', enum: LoanProductType, unique: true })
  productType: LoanProductType;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  maxAmount: BigNumber;

  @Column({ type: 'int' })
  maxTenureMonths: number;

  /** Pre-savings requirement as percentage of loan amount, e.g. 0.25 for 25% */
  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  preSavingsPercentage: BigNumber;

  @Column({ type: 'boolean', default: false })
  requiresBusinessPlan: boolean;

  @Column({ type: 'boolean', default: false })
  requiresPropertyProof: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
