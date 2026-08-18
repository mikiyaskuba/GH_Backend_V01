import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('audit_logs')
export class AuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100, nullable: true })
  userId: string | null;

  @Column({ length: 50, nullable: true })
  userRole: string | null;

  @Column({ length: 100 })
  action: string;

  @Column({ length: 100 })
  entityName: string;

  @Column({ length: 100, nullable: true })
  entityId: string | null;

  @Column({ type: 'text', nullable: true })
  beforeValues: string | null;

  @Column({ type: 'text', nullable: true })
  afterValues: string | null;

  @Column({ length: 50, nullable: true })
  ipAddress: string | null;

  @Column({ length: 255, nullable: true })
  userAgent: string | null;

  @CreateDateColumn()
  timestamp: Date;
}
