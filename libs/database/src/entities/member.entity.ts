import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { MemberStatus, MemberRole, EmploymentType } from '../enums/sacco-domain.enum';
import { BigNumberTransformer } from '../transformers/bignumber.transformer';
import BigNumber from 'bignumber.js';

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

  @Column({ type: 'simple-enum', enum: MemberStatus, default: MemberStatus.PENDING })
  status: MemberStatus;

  @Column({ type: 'simple-enum', enum: MemberRole, default: MemberRole.MEMBER })
  role: MemberRole;

  @Column({ type: 'simple-enum', enum: EmploymentType, default: EmploymentType.EMPLOYED })
  employmentType: EmploymentType;

  @Column({ length: 100, nullable: true })
  employerName: string | null;

  @Column({ length: 200, nullable: true })
  employerAddress: string | null;

  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  salaryAmount: BigNumber | null;

  @Column({ length: 50, nullable: true })
  businessLicenseNumber: string | null;

  @Column({ length: 100, nullable: true })
  spouseFullName: string | null;

  @Column({ length: 20, nullable: true })
  spousePhoneNumber: string | null;

  @Column({ type: 'boolean', default: false })
  spouseConsentVerified: boolean;

  /** bcrypt hash — nullable to allow gradual password onboarding */
  @Column({ type: 'text', nullable: true, select: false })
  passwordHash: string | null;

  @Column({ type: 'int', default: 0 })
  consecutiveSavingsMonths: number;

  @Column({ type: 'date', nullable: true })
  maritalStatusCertDate: Date;

  // Nullable (no DB default): better-sqlite3 fails to apply defaults on
  // transformer columns; readers already fall back to 0 via `|| new BigNumber(0)`.
  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  recruiterCommissionEarned: BigNumber | null;

  @Column({ type: 'text', nullable: true, transformer: new BigNumberTransformer() })
  recruiterCommissionPaid: BigNumber | null;

  @Column({ type: 'int', default: 0 })
  failedLoginAttempts: number;

  // No explicit type: TypeORM maps Date → 'datetime' (better-sqlite3) / 'timestamp' (postgres)
  @Column({ nullable: true })
  lockedUntil: Date | null;

  @Column({ type: 'text', nullable: true, select: false })
  twoFactorSecret: string | null;

  @Column({ type: 'boolean', default: false })
  isTwoFactorEnabled: boolean;

  @Column({ length: 6, nullable: true })
  otpCode: string | null;

  @Column({ nullable: true })
  otpExpiresAt: Date | null;

  /** Soft-delete marker (regulatory data retention — hard delete FORBIDDEN). */
  @Column({ type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ nullable: true })
  deletedAt: Date | null;

  @Column({ length: 100, nullable: true })
  deletedByUserId: string | null;

  @ManyToOne(() => MemberEntity, { nullable: true })
  @JoinColumn({ name: 'referred_by_member_id' })
  referredByMember: MemberEntity;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
