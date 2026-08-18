import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ChartOfAccountType } from '../enums/sacco-domain.enum';

@Entity('chart_of_accounts')
export class ChartOfAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 20 })
  code: string;

  @Column({ length: 150 })
  name: string;

  @Column({ type: 'simple-enum', enum: ChartOfAccountType })
  accountType: ChartOfAccountType;

  @Column({ length: 20, nullable: true })
  parentCode: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** True once any journal posting has referenced this account — history blocks hard edits. */
  @Column({ type: 'boolean', default: false })
  hasHistory: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
