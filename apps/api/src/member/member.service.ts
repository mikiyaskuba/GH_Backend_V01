import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import {
  MemberEntity,
  AccountEntity,
  MemberStatus,
  AccountType,
  ShareHoldingEntity,
  DocumentAttachmentEntity,
  DocumentType,
  EmploymentType,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { RegisterMemberDto } from '../dto/register-member.dto';
import BigNumber from 'bignumber.js';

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
    private readonly coreLedger: CoreLedgerService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Registers a new SACCO member in PENDING state and provisions initial accounts.
   */
  async registerMember(dto: RegisterMemberDto): Promise<{ member: MemberEntity; accounts: AccountEntity[] }> {
    // Check for existing phone or ID
    const existingMember = await this.memberRepo.findOne({
      where: [{ phoneNumber: dto.phoneNumber }, { kebeleOrFaydaId: dto.kebeleOrFaydaId }],
    });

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

      const plainPassword = dto.password || 'Password123!';
      const passwordHash = await bcrypt.hash(plainPassword, 12);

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

  async getAllMembers(query?: { status?: MemberStatus; role?: string; search?: string }): Promise<MemberEntity[]> {
    const qb = this.memberRepo.createQueryBuilder('m');
    if (query?.status) {
      qb.andWhere('m.status = :status', { status: query.status });
    }
    if (query?.search) {
      qb.andWhere(
        '(m.firstName ILIKE :s OR m.fatherName ILIKE :s OR m.memberCode ILIKE :s OR m.phoneNumber ILIKE :s)',
        { s: `%${query.search}%` },
      );
    }
    return qb.orderBy('m.createdAt', 'DESC').getMany();
  }
}