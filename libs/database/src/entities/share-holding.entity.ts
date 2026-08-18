import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MemberEntity } from './member.entity';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

@Entity('share_holdings')
export class ShareHoldingEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MemberEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'member_id' })
  member: MemberEntity;

  @Column({ unique: true, length: 50 })
  certificateNumber: string;

  @Column({ type: 'int' })
  numberOfShares: number;

  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  unitPrice: BigNumber;

  @Column({ type: 'text', transformer: new BigNumberTransformer() })
  totalAmount: BigNumber;

  @Column({ type: 'date' })
  purchaseDate: Date;

  @Column({ type: 'boolean', default: false })
  isLockedForCollateral: boolean;

  @Column({ type: 'boolean', default: false })
  isRedeemed: boolean;

  @Column({ nullable: true })
  redeemedAt: Date | null;

  @Column({ length: 100, nullable: true })
  redeemedByUserId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
