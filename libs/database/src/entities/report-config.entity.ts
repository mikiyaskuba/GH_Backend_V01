import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReportConfigType } from '../enums/sacco-domain.enum';

@Entity('report_configs')
export class ReportConfigEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  userId: string;

  @Column({ length: 150 })
  name: string;

  @Column({ type: 'simple-enum', enum: ReportConfigType, default: ReportConfigType.CUSTOM })
  reportType: ReportConfigType;

  /** JSON string of filter values, e.g. {"status":"ACTIVE","dateFrom":"2026-01-01"} */
  @Column({ type: 'text', nullable: true })
  filtersJson: string | null;

  /** JSON string of display settings, e.g. {"groupBy":"productType","sortBy":"amount"} */
  @Column({ type: 'text', nullable: true })
  displayJson: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
