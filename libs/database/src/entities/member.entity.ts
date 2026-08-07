import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { MemberStatus, MemberRole } from '../enums/sacco-domain.enum';

@Entity('members')
export class MemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 20 })
  memberCode: string;

  @Column({ length: 50 })
  firstName: string;

  @Column({ length: 50 })
  fatherName: string;

  @Column({ length: 50 })
  grandFatherName: string;

  @Column({ unique: true, length: 15 })
  phoneNumber: string;

  @Column({ length: 50 })
  kebeleOrFaydaId: string;

  @Column({ type: 'enum', enum: MemberStatus, default: MemberStatus.PENDING })
  status: MemberStatus;

  @Column({ type: 'enum', enum: MemberRole, default: MemberRole.MEMBER })
  role: MemberRole;

  /** bcrypt hash — nullable to allow gradual password onboarding */
  @Column({ type: 'text', nullable: true, select: false })
  passwordHash: string | null;

  @Column({ type: 'int', default: 0 })
  consecutiveSavingsMonths: number;

  @Column({ type: 'date', nullable: true })
  maritalStatusCertDate: Date;

  @ManyToOne(() => MemberEntity, { nullable: true })
  @JoinColumn({ name: 'referred_by_member_id' })
  referredByMember: MemberEntity;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
