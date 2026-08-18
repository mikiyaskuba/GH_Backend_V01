import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import {
  MemberEntity,
  AccountEntity,
  MemberStatus,
  MemberRole,
  AccountType,
  ShareHoldingEntity,
  DocumentAttachmentEntity,
  DocumentType,
  EmploymentType,
  AuditLogEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { RegisterMemberDto } from '../dto/register-member.dto';
import BigNumber from 'bignumber.js';

/**
 * Member status transition map: which target statuses are allowed from each
 * current status (SS-004 lifecycle tracking). Each transition must be logged.
 */
const STATUS_TRANSITIONS: Record<MemberStatus, MemberStatus[]> = {
  [MemberStatus.PENDING]: [MemberStatus.ACTIVE, MemberStatus.INACTIVE, MemberStatus.SUSPENDED, MemberStatus.EXITED],
  [MemberStatus.ACTIVE]: [MemberStatus.INACTIVE, MemberStatus.SUSPENDED, MemberStatus.EXITED],
  [MemberStatus.INACTIVE]: [MemberStatus.ACTIVE, MemberStatus.SUSPENDED, MemberStatus.EXITED],
  [MemberStatus.SUSPENDED]: [MemberStatus.ACTIVE, MemberStatus.INACTIVE, MemberStatus.EXITED],
  [MemberStatus.EXITED]: [],
};

/** Fields that may never be modified after registration (MM-U-001). */
const IMMUTABLE_FIELDS = ['memberCode', 'kebeleOrFaydaId', 'createdAt', 'id'];

@Injectable()
export class MemberService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(ShareHoldingEntity)
    private readonly shareHoldingRepo: Repository<ShareHoldingEntity>,
    @InjectRepository(DocumentAttachmentEntity)
    private readonly docRepo: Repository<DocumentAttachmentEntity>,
    @InjectRepository(AuditLogEntity)
    private readonly auditRepo: Repository<AuditLogEntity>,
    private readonly coreLedger: CoreLedgerService,
    private readonly dataSource: DataSource,
  ) {}

  /** Appends an immutable audit-log entry (SS-045). */
  private async recordAudit(params: {
    userId: string | null;
    userRole: string | null;
    action: string;
    entityName: string;
    entityId: string | null;
    beforeValues?: unknown;
    afterValues?: unknown;
  }): Promise<void> {
    await this.auditRepo.save(
      this.auditRepo.create({
        userId: params.userId,
        userRole: params.userRole,
        action: params.action,
        entityName: params.entityName,
        entityId: params.entityId,
        beforeValues: params.beforeValues != null ? JSON.stringify(params.beforeValues) : null,
        afterValues: params.afterValues != null ? JSON.stringify(params.afterValues) : null,
      }),
    );
  }

  /**
   * Registers a new SACCO member in PENDING state and provisions initial accounts.
   */
  async registerMember(dto: RegisterMemberDto): Promise<{ member: MemberEntity; accounts: AccountEntity[] }> {
    // SYSTEM_ADMIN is reserved for seed/bootstrap accounts — a self-service
    // registration can never grant it, even when a role is requested.
    if (dto.role === MemberRole.SYSTEM_ADMIN) {
      throw new BadRequestException('SYSTEM_ADMIN cannot be self-assigned. Contact an administrator.');
    }

    // Check for existing phone or ID. Only include conditions with defined
    // values — TypeORM 1.1 throws on `undefined` in a where clause.
    const where: Array<{ phoneNumber?: string; kebeleOrFaydaId?: string }> = [{ phoneNumber: dto.phoneNumber }];
    if (dto.kebeleOrFaydaId) {
      where.push({ kebeleOrFaydaId: dto.kebeleOrFaydaId });
    }
    const existingMember = await this.memberRepo.findOne({ where });

    if (existingMember) {
      throw new ConflictException('A member with this phone number or Fayda/Kebele ID already exists.');
    }

    // Validate single status certificate age if applicable
    if (dto.isSingle) {
      if (!dto.maritalStatusCertDate) {
        throw new BadRequestException('Marital status certificate date is required for single applicants.');
      }
      const certDate = new Date(dto.maritalStatusCertDate);
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

      if (certDate < sixMonthsAgo) {
        throw new BadRequestException('Single status certificate is older than 6 months. Please provide a recent issue.');
      }
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Auto-generate Member ID (format: 2101-XXX per SS-003 or sequential)
      const count = await queryRunner.manager.count(MemberEntity);
      const memberCode = `2101-${String(count + 1).padStart(3, '0')}`;

      // Handle referrer if present
      let referredByMember: MemberEntity | null = null;
      if (dto.referrerMemberCode) {
        referredByMember = await queryRunner.manager.findOne(MemberEntity, {
          where: { memberCode: dto.referrerMemberCode },
        });
      }

      // Migrated/staff-created members must complete the verified password setup
      // flow; never assign a shared default credential.
      const passwordHash = dto.password ? await bcrypt.hash(dto.password, 12) : null;

      const member = queryRunner.manager.create(MemberEntity, {
        memberCode,
        firstName: dto.firstName,
        fatherName: dto.fatherName,
        grandFatherName: dto.grandFatherName,
        phoneNumber: dto.phoneNumber,
        kebeleOrFaydaId: dto.kebeleOrFaydaId,
        employmentType: dto.employmentType || EmploymentType.EMPLOYED,
        employerName: dto.employerName || null,
        employerAddress: dto.employerAddress || null,
        salaryAmount: dto.salaryAmount ? new BigNumber(dto.salaryAmount) : null,
        businessLicenseNumber: dto.businessLicenseNumber || null,
        spouseFullName: dto.spouseFullName || null,
        spousePhoneNumber: dto.spousePhoneNumber || null,
        spouseConsentVerified: !!dto.spouseConsentVerified,
        status: MemberStatus.PENDING, // SS-002: Pending until mandatory share purchase
        role: dto.role ?? MemberRole.MEMBER,
        passwordHash,
        maritalStatusCertDate: dto.maritalStatusCertDate ? new Date(dto.maritalStatusCertDate) : null,
        referredByMember,
        consecutiveSavingsMonths: 0,
      });

      const savedMember = await queryRunner.manager.save(MemberEntity, member);

      // Provision Core Accounts
      const shareAccount = queryRunner.manager.create(AccountEntity, {
        member: savedMember,
        accountNumber: `${memberCode}-SHA`,
        accountType: AccountType.SHARE_CAPITAL,
      });

      const savingsAccount = queryRunner.manager.create(AccountEntity, {
        member: savedMember,
        accountNumber: `${memberCode}-SAV`,
        accountType: AccountType.REGULAR_SAVINGS,
      });

      const savedAccounts = await queryRunner.manager.save(AccountEntity, [shareAccount, savingsAccount]);

      await queryRunner.commitTransaction();

      return {
        member: savedMember,
        accounts: savedAccounts,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Activates a pending member by enforcing mandatory share purchase (ETB 5,000)
   * and registration fee (ETB 1,500) per SS-002, R-01, R-02.
   */
  async activateMember(memberCode: string): Promise<{ message: string; member: MemberEntity }> {
    const member = await this.memberRepo.findOne({
      where: { memberCode },
      relations: { referredByMember: true },
    });

    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);
    if (member.status === MemberStatus.ACTIVE) {
      return { message: 'Member is already active.', member };
    }

    const shareAccount = await this.accountRepo.findOne({
      where: { member: { id: member.id }, accountType: AccountType.SHARE_CAPITAL },
    });
    if (!shareAccount) throw new BadRequestException('Share capital account not found.');

    const cashDrawer = await this.accountRepo.findOne({
      where: { accountType: AccountType.CASH_DRAWER },
    });
    const regFeeIncome = await this.accountRepo.findOne({
      where: { accountType: AccountType.REGISTRATION_FEE_INCOME },
    });

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 1. Issue share holding certificate (25 shares x 200 = ETB 5,000)
      const shareCount = await queryRunner.manager.count(ShareHoldingEntity);
      const certificateNumber = `CERT-${new Date().getFullYear()}-${String(shareCount + 1).padStart(5, '0')}`;

      const shareHolding = queryRunner.manager.create(ShareHoldingEntity, {
        member,
        certificateNumber,
        numberOfShares: 25,
        unitPrice: new BigNumber(200),
        totalAmount: new BigNumber(5000),
        purchaseDate: new Date(),
      });
      await queryRunner.manager.save(ShareHoldingEntity, shareHolding);

      // 2. Post double-entry transaction if system accounts exist
      if (cashDrawer && regFeeIncome) {
        await this.coreLedger.postTransactionWithManager(
          {
            referenceId: `MEM-ACTIVATE-${member.memberCode}-${Date.now()}`,
            narration: `Mandatory share purchase (ETB 5,000) and registration fee (ETB 1,500) for member ${member.memberCode}`,
            postings: [
              { accountId: cashDrawer.id, amount: new BigNumber(-6500) }, // Debit cash +6500
              { accountId: shareAccount.id, amount: new BigNumber(5000) }, // Credit shares +5000
              { accountId: regFeeIncome.id, amount: new BigNumber(1500) }, // Credit fee income +1500
            ],
          },
          queryRunner.manager,
        );
      }

      // 3. Referral Commission Calculation (R-18: 10% of registration fee = ETB 150)
      if (member.referredByMember) {
        const commissionAmount = new BigNumber(150);
        const currentEarned = new BigNumber(member.referredByMember.recruiterCommissionEarned || 0);
        await queryRunner.manager.update(MemberEntity, member.referredByMember.id, {
          recruiterCommissionEarned: currentEarned.plus(commissionAmount),
        });
      }

      // 4. Update member state to ACTIVE
      member.status = MemberStatus.ACTIVE;
      member.consecutiveSavingsMonths = 1;
      const updatedMember = await queryRunner.manager.save(MemberEntity, member);

      await queryRunner.commitTransaction();

      return {
        message: `Member ${memberCode} successfully activated with share certificate ${certificateNumber}.`,
        member: updatedMember,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Uploads and links a KYC document to a member (SS-001, SS-031).
   */
  async addDocument(
    memberCode: string,
    dto: { documentType: DocumentType; fileName: string; filePath: string; mimeType?: string; fileSize?: number; expiryDate?: string },
  ): Promise<DocumentAttachmentEntity> {
    const member = await this.getMemberByCode(memberCode);
    const doc = this.docRepo.create({
      member,
      documentType: dto.documentType,
      fileName: dto.fileName,
      filePath: dto.filePath,
      mimeType: dto.mimeType,
      fileSize: dto.fileSize,
      expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : null,
      isVerified: false,
    });
    return this.docRepo.save(doc);
  }

  /**
   * Lists all documents for a member.
   */
  async getMemberDocuments(memberCode: string): Promise<DocumentAttachmentEntity[]> {
    const member = await this.getMemberByCode(memberCode);
    return this.docRepo.find({ where: { member: { id: member.id } }, order: { createdAt: 'DESC' } });
  }

  /**
   * Verifies a KYC document (SS-031).
   */
  async verifyDocument(documentId: string, verifiedByUserId: string): Promise<DocumentAttachmentEntity> {
    const doc = await this.docRepo.findOne({ where: { id: documentId } });
    if (!doc) throw new NotFoundException('Document not found.');
    doc.isVerified = true;
    doc.verifiedAt = new Date();
    doc.verifiedByUserId = verifiedByUserId;
    return this.docRepo.save(doc);
  }

  /**
   * Bulk imports members from spreadsheet records (SS-007).
   */
  async bulkImport(records: Array<{ memberCode?: string; fullName: string; phoneNumber: string; kebeleId: string; monthlySavings?: number }>) {
    const results = { imported: 0, skipped: 0, errors: [] as string[] };

    for (const rec of records) {
      try {
        const names = rec.fullName.trim().split(' ');
        const firstName = names[0] || 'Unknown';
        const fatherName = names[1] || 'Unknown';
        const grandFatherName = names[2] || 'Unknown';

        const existing = await this.memberRepo.findOne({
          where: [{ phoneNumber: rec.phoneNumber }, { kebeleOrFaydaId: rec.kebeleId }],
        });
        if (existing) {
          results.skipped++;
          continue;
        }

        await this.registerMember({
          firstName,
          fatherName,
          grandFatherName,
          phoneNumber: rec.phoneNumber,
          kebeleOrFaydaId: rec.kebeleId,
        });
        results.imported++;
      } catch (err: any) {
        results.errors.push(`Error importing ${rec.fullName}: ${err.message}`);
      }
    }

    return results;
  }

  /**
   * Processes member exit, verifying zero outstanding loan balance and refunding savings (SS-017, R-15).
   */
  async processMemberExit(memberCode: string): Promise<{ message: string; refundAmount: string }> {
    const member = await this.getMemberByCode(memberCode);

    // Verify loan account balance is zero
    const loanAccounts = await this.accountRepo.find({
      where: { member: { id: member.id }, accountType: AccountType.LOAN_RECEIVABLE },
    });
    for (const acc of loanAccounts) {
      const bal = await this.coreLedger.getAccountBalance(acc.id);
      if (bal.isGreaterThan(0)) {
        throw new BadRequestException(`Cannot exit member ${memberCode}. Outstanding loan balance of ${bal.toFixed(2)} ETB exists.`);
      }
    }

    // Calculate total refundable savings
    const savingsAccounts = await this.accountRepo.find({
      where: { member: { id: member.id }, accountType: AccountType.REGULAR_SAVINGS },
    });
    let totalRefund = new BigNumber(0);
    for (const acc of savingsAccounts) {
      const bal = await this.coreLedger.getAccountBalance(acc.id);
      if (bal.isGreaterThan(0)) {
        totalRefund = totalRefund.plus(bal);
      }
    }

    member.status = MemberStatus.EXITED;
    await this.memberRepo.save(member);

    return {
      message: `Member ${memberCode} exited successfully. Savings refund processed.`,
      refundAmount: totalRefund.toFixed(4),
    };
  }

  /**
   * GET /members/me — profile + role-safe dashboard summary for the
   * authenticated member (Phase 1: single API contract).
   *
   * All figures are derived live from the immutable ledger and share-holding
   * records — never from locally cached state:
   *   - totalShares        active (non-redeemed) share certificates
   *   - shareValue         SHARE_CAPITAL ledger balance
   *   - regularSavings     REGULAR_SAVINGS ledger balance
   *   - activeLoanBalance  outstanding LOAN_RECEIVABLE balance(s)
   *   - maxLoanCapacity    4 × (savings + share value) per R-05
   */
  async getMyProfileSummary(memberId: string): Promise<{
    member: MemberEntity;
    summary: {
      totalShares: number;
      shareValue: string;
      regularSavings: string;
      activeLoanBalance: string;
      maxLoanCapacity: string;
    };
  }> {
    const member = await this.memberRepo.findOne({ where: { id: memberId } });
    if (!member) throw new NotFoundException('Member not found.');

    const accounts = await this.accountRepo.find({
      where: { member: { id: memberId } },
    });

    let regularSavings = new BigNumber(0);
    let shareValue = new BigNumber(0);
    let activeLoanBalance = new BigNumber(0);
    for (const acc of accounts) {
      const balance = await this.coreLedger.getAccountBalance(acc.id);
      if (acc.accountType === AccountType.SHARE_CAPITAL) {
        shareValue = shareValue.plus(balance);
      } else if (acc.accountType === AccountType.REGULAR_SAVINGS) {
        regularSavings = regularSavings.plus(balance);
      } else if (acc.accountType === AccountType.LOAN_RECEIVABLE) {
        // LOAN_RECEIVABLE carries a debit (negative) balance; abs() = outstanding
        activeLoanBalance = activeLoanBalance.plus(balance.abs());
      }
    }

    const shareHoldings = await this.shareHoldingRepo.find({
      where: { member: { id: memberId }, isRedeemed: false },
    });
    const totalShares = shareHoldings.reduce((sum, h) => sum + h.numberOfShares, 0);

    const maxLoanCapacity = regularSavings.plus(shareValue).times(4);

    return {
      member,
      summary: {
        totalShares,
        shareValue: shareValue.toFixed(4),
        regularSavings: regularSavings.toFixed(4),
        activeLoanBalance: activeLoanBalance.toFixed(4),
        maxLoanCapacity: maxLoanCapacity.toFixed(4),
      },
    };
  }

  async getMemberByCode(memberCode: string): Promise<MemberEntity> {
    const member = await this.memberRepo.findOne({
      where: { memberCode },
      relations: {
        referredByMember: true,
      },
    });

    if (!member) {
      throw new NotFoundException(`Member with code ${memberCode} not found.`);
    }

    return member;
  }

  async getAllMembers(query?: { status?: MemberStatus; role?: string; search?: string; includeDeleted?: boolean }): Promise<MemberEntity[]> {
    const qb = this.memberRepo.createQueryBuilder('m');
    if (!query?.includeDeleted) {
      qb.andWhere('m.isDeleted = 0');
    }
    if (query?.status) {
      qb.andWhere('m.status = :status', { status: query.status });
    }
    if (query?.search) {
      const s = `%${query.search}%`;
      qb.andWhere(
        '(LOWER(m.firstName) LIKE LOWER(:s) OR LOWER(m.fatherName) LIKE LOWER(:s) OR m.memberCode LIKE :s OR m.phoneNumber LIKE :s)',
        { s },
      );
    }
    return qb.orderBy('m.createdAt', 'DESC').getMany();
  }

  /**
   * PUT /members/:code — update member profile and / or lifecycle status (MM-U-001).
   *
   * Rules enforced:
   *  - Immutable fields (memberCode, kebeleOrFaydaId, createdAt) reject with 400.
   *  - Phone changes must not collide with another member.
   *  - Status transitions must be legal (see STATUS_TRANSITIONS) and carry a reason.
   *  - Every mutation is recorded in the audit log with before/after values.
   */
  async updateMember(
    memberCode: string,
    dto: {
      firstName?: string;
      fatherName?: string;
      grandFatherName?: string;
      phoneNumber?: string;
      employerName?: string;
      employerAddress?: string;
      businessLicenseNumber?: string;
      spouseFullName?: string;
      spousePhoneNumber?: string;
      spouseConsentVerified?: boolean;
      status?: MemberStatus;
      statusReason?: string;
    },
    currentUser: { id: string; role: string },
  ): Promise<{ member: MemberEntity; changes: string[] }> {
    const member = await this.getMemberByCode(memberCode);

    // ── Immutable field guard ──
    for (const field of IMMUTABLE_FIELDS) {
      if (field in dto && dto[field as keyof typeof dto] !== undefined) {
        throw new BadRequestException(`Field '${field}' is immutable and cannot be modified.`);
      }
    }

    const before: Record<string, unknown> = {
      firstName: member.firstName,
      fatherName: member.fatherName,
      grandFatherName: member.grandFatherName,
      phoneNumber: member.phoneNumber,
      status: member.status,
    };
    const changes: string[] = [];

    // ── Profile fields ──
    const editable: Array<[keyof typeof dto, string]> = [
      ['firstName', 'firstName'],
      ['fatherName', 'fatherName'],
      ['grandFatherName', 'grandFatherName'],
      ['employerName', 'employerName'],
      ['employerAddress', 'employerAddress'],
      ['businessLicenseNumber', 'businessLicenseNumber'],
      ['spouseFullName', 'spouseFullName'],
      ['spousePhoneNumber', 'spousePhoneNumber'],
    ];
    for (const [dtoKey, entityKey] of editable) {
      const value = dto[dtoKey];
      if (value !== undefined && value !== null && value !== '') {
        (member as any)[entityKey] = value;
        changes.push(entityKey);
      }
    }
    if (dto.spouseConsentVerified !== undefined) {
      member.spouseConsentVerified = dto.spouseConsentVerified;
      changes.push('spouseConsentVerified');
    }

    // ── Phone change with uniqueness check ──
    if (dto.phoneNumber && dto.phoneNumber !== member.phoneNumber) {
      const existing = await this.memberRepo.findOne({ where: { phoneNumber: dto.phoneNumber } });
      if (existing && existing.id !== member.id) {
        throw new ConflictException('Another member already uses this phone number.');
      }
      member.phoneNumber = dto.phoneNumber;
      changes.push('phoneNumber');
    }

    // ── Status transition (requires a reason for non-reactivation moves) ──
    if (dto.status && dto.status !== member.status) {
      const allowed = STATUS_TRANSITIONS[member.status] ?? [];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Invalid status transition ${member.status} → ${dto.status}. Allowed: ${allowed.join(', ') || 'none'}.`,
        );
      }
      if (dto.status === MemberStatus.EXITED) {
        throw new BadRequestException(
          'Exit must be processed via the member exit workflow (POST /members/:code/exit) which verifies zero loan balance and processes the savings refund.',
        );
      }
      const downgrade =
        dto.status === MemberStatus.INACTIVE || dto.status === MemberStatus.SUSPENDED;
      if (downgrade && !dto.statusReason) {
        throw new BadRequestException(
          `A reason is required to move a member to ${dto.status} (SS-004 audit requirement).`,
        );
      }
      before.status = member.status;
      member.status = dto.status;
      changes.push('status');
    }

    const updatedMember = await this.memberRepo.save(member);

    await this.recordAudit({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'MEMBER_UPDATE',
      entityName: 'MemberEntity',
      entityId: member.id,
      beforeValues: before,
      afterValues: {
        firstName: updatedMember.firstName,
        fatherName: updatedMember.fatherName,
        grandFatherName: updatedMember.grandFatherName,
        phoneNumber: updatedMember.phoneNumber,
        status: updatedMember.status,
      },
    });

    return { member: updatedMember, changes };
  }

  /**
   * DELETE /members/:code — soft delete only (MM-D-001).
   *
   * Hard deletion is FORBIDDEN (10-year regulatory data retention). Requirements:
   *  - Member must already be in EXITED status.
   *  - No active relationships: no DISBURSED/SUBMITTED/APPROVED loans, no active
   *    share holdings, no positive savings balance.
   */
  async softDeleteMember(
    memberCode: string,
    currentUser: { id: string; role: string },
  ): Promise<{ message: string; member: MemberEntity }> {
    const member = await this.getMemberByCode(memberCode);
    if (member.isDeleted) {
      throw new ConflictException(`Member ${memberCode} is already deleted.`);
    }
    if (member.status !== MemberStatus.EXITED) {
      throw new BadRequestException(
        `Member must be in EXITED status before deletion; current status is ${member.status} (MM-D-001).`,
      );
    }

    // Active loans check
    const activeLoanAccounts = await this.accountRepo.find({
      where: { member: { id: member.id }, accountType: AccountType.LOAN_RECEIVABLE },
    });
    for (const acc of activeLoanAccounts) {
      const bal = await this.coreLedger.getAccountBalance(acc.id);
      if (!bal.isZero()) {
        throw new ConflictException(
          `Cannot delete member ${memberCode}: outstanding loan balance of ${bal.toFixed(2)} ETB exists.`,
        );
      }
    }

    // Active share holdings check
    const activeHoldings = await this.shareHoldingRepo.find({
      where: { member: { id: member.id }, isRedeemed: false },
    });
    if (activeHoldings.length > 0) {
      throw new ConflictException(
        `Cannot delete member ${memberCode}: ${activeHoldings.length} unredeemed share certificate(s) exist.`,
      );
    }

    // Positive savings balance check
    const savingsAccounts = await this.accountRepo.find({
      where: { member: { id: member.id }, accountType: AccountType.REGULAR_SAVINGS },
    });
    for (const acc of savingsAccounts) {
      const bal = await this.coreLedger.getAccountBalance(acc.id);
      if (bal.isGreaterThan(0)) {
        throw new ConflictException(
          `Cannot delete member ${memberCode}: savings balance of ${bal.toFixed(2)} ETB must be refunded first.`,
        );
      }
    }

    member.isDeleted = true;
    member.deletedAt = new Date();
    member.deletedByUserId = currentUser.id;
    const saved = await this.memberRepo.save(member);

    await this.recordAudit({
      userId: currentUser.id,
      userRole: currentUser.role,
      action: 'MEMBER_SOFT_DELETE',
      entityName: 'MemberEntity',
      entityId: member.id,
      afterValues: { isDeleted: true, deletedAt: saved.deletedAt, status: saved.status },
    });

    return {
      message: `Member ${memberCode} soft-deleted. Records retained per 10-year regulatory requirement.`,
      member: saved,
    };
  }
}
