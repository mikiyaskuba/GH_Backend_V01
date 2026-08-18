import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MemberEntity, AuditLogEntity, AccountEntity, MemberRole, MemberStatus, AccountType } from '@app/database';
import { DataSource } from 'typeorm';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let memberRepo: any;
  let auditRepo: any;
  let dataSource: any;

  const staffUser: Partial<MemberEntity> = {
    id: 'user-1',
    memberCode: 'LO-001',
    firstName: 'Lemlem',
    fatherName: 'Abebe',
    grandFatherName: 'Kebede',
    phoneNumber: '+251911000001',
    role: MemberRole.LOAN_OFFICER,
    status: MemberStatus.ACTIVE,
    isTwoFactorEnabled: false,
    isDeleted: false,
    createdAt: new Date(),
  };

  beforeEach(async () => {
    memberRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn((m) => m),
    };
    auditRepo = {
      create: jest.fn((d) => d),
      save: jest.fn((d) => d),
    };
    dataSource = {
      createQueryRunner: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: getRepositoryToken(AuditLogEntity), useValue: auditRepo },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  const buildQueryRunner = () => {
    const savedMember = {
      id: 'staff-1',
      memberCode: '2101-999',
      firstName: 'Marta',
      fatherName: 'Haile',
      grandFatherName: 'Teller',
      phoneNumber: '+251911000008',
      kebeleOrFaydaId: 'FAYDA-CSH-002',
      role: MemberRole.CASHIER,
      status: MemberStatus.ACTIVE,
      isTwoFactorEnabled: false,
      isDeleted: false,
      createdAt: new Date(),
    };
    const manager = {
      count: jest.fn().mockResolvedValue(998),
      create: jest.fn((_entity, data) => ({ ...data })),
      save: jest.fn((_entity, data) => data),
    };
    const runner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager,
    };
    // manager.save(MemberEntity, member) returns the saved member
    manager.save.mockImplementation((entity: any, data: any) => {
      if (entity === MemberEntity) return Promise.resolve(savedMember);
      return Promise.resolve(data);
    });
    dataSource.createQueryRunner.mockReturnValue(runner);
    return runner;
  };

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('listUsers', () => {
    it('should return only staff users (role != MEMBER), excluding soft-deleted', async () => {
      // Repo applies the isDeleted filter; role filter is applied in the service.
      memberRepo.find.mockResolvedValue([
        { ...staffUser, id: 'u1' },
        { ...staffUser, id: 'u2', role: MemberRole.ADMIN },
        { ...staffUser, id: 'u3', role: MemberRole.MEMBER },
      ]);

      const result = await service.listUsers();

      expect(memberRepo.find).toHaveBeenCalledWith({
        where: { isDeleted: false },
        order: { createdAt: 'ASC' },
      });
      expect(result.map((u) => u.memberCode)).toEqual(['LO-001', 'LO-001']);
      expect(result).toHaveLength(2);
      expect(result[0]).toHaveProperty('fullName', 'Lemlem Abebe Kebede');
      expect(result[0]).toHaveProperty('role', MemberRole.LOAN_OFFICER);
    });
  });

  describe('createStaffUser', () => {
    const dto = {
      firstName: 'Marta',
      fatherName: 'Haile',
      grandFatherName: 'Teller',
      phoneNumber: '+251911000008',
      kebeleOrFaydaId: 'FAYDA-CSH-002',
      password: 'StaffPass123!',
      role: MemberRole.CASHIER,
    };
    const actor = { id: 'admin-1', role: MemberRole.ADMIN };

    it('should create the staff user, provision accounts, and audit in one transaction', async () => {
      memberRepo.findOne.mockResolvedValue(null);
      const runner = buildQueryRunner();

      const result = await service.createStaffUser(dto, actor);

      expect(memberRepo.findOne).toHaveBeenCalledWith({
        where: [{ phoneNumber: dto.phoneNumber }, { kebeleOrFaydaId: dto.kebeleOrFaydaId }],
      });
      // Member created with the staff role, ACTIVE status, and sequential code
      expect(runner.manager.create).toHaveBeenCalledWith(
        MemberEntity,
        expect.objectContaining({
          memberCode: '2101-999',
          role: MemberRole.CASHIER,
          status: MemberStatus.ACTIVE,
        }),
      );
      // Share + savings accounts provisioned
      expect(runner.manager.create).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ accountNumber: '2101-999-SHA', accountType: AccountType.SHARE_CAPITAL }),
      );
      expect(runner.manager.create).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({ accountNumber: '2101-999-SAV', accountType: AccountType.REGULAR_SAVINGS }),
      );
      // Immutable audit entry
      expect(runner.manager.create).toHaveBeenCalledWith(
        AuditLogEntity,
        expect.objectContaining({
          userId: 'admin-1',
          userRole: MemberRole.ADMIN,
          action: 'USER_CREATED',
          afterValues: JSON.stringify({ memberCode: '2101-999', role: MemberRole.CASHIER }),
        }),
      );
      expect(runner.commitTransaction).toHaveBeenCalled();
      expect(runner.release).toHaveBeenCalled();
      expect(result.memberCode).toBe('2101-999');
      expect(result.role).toBe(MemberRole.CASHIER);
    });

    it('should reject assigning the MEMBER role', async () => {
      await expect(
        service.createStaffUser({ ...dto, role: MemberRole.MEMBER }, actor),
      ).rejects.toThrow(BadRequestException);
      expect(memberRepo.findOne).not.toHaveBeenCalled();
    });

    it('should reject duplicate phone number or ID', async () => {
      memberRepo.findOne.mockResolvedValue({ ...staffUser, id: 'existing' });

      await expect(service.createStaffUser(dto, actor)).rejects.toThrow(ConflictException);
      expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
    });

    it('should detect a phone duplicate even when kebeleOrFaydaId is omitted', async () => {
      memberRepo.findOne.mockResolvedValue({ ...staffUser, id: 'existing' });
      const { kebeleOrFaydaId, ...dtoWithoutKebele } = dto;

      await expect(service.createStaffUser(dtoWithoutKebele as any, actor)).rejects.toThrow(ConflictException);
      expect(memberRepo.findOne).toHaveBeenCalledWith({ where: [{ phoneNumber: dto.phoneNumber }] });
      expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
    });

    it('should roll back and rethrow on failure', async () => {
      memberRepo.findOne.mockResolvedValue(null);
      const runner = buildQueryRunner();
      runner.manager.save.mockRejectedValue(new Error('db down'));

      await expect(service.createStaffUser(dto, actor)).rejects.toThrow('db down');
      expect(runner.rollbackTransaction).toHaveBeenCalled();
      expect(runner.release).toHaveBeenCalled();
    });
  });

  describe('updateRole', () => {
    it('should change the role and write an audit entry', async () => {
      memberRepo.findOne.mockResolvedValue(staffUser);

      const result = await service.updateRole('LO-001', MemberRole.MANAGER, {
        id: 'admin-1',
        role: MemberRole.ADMIN,
      });

      expect(memberRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ role: MemberRole.MANAGER }),
      );
      expect(auditRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'admin-1',
          action: 'USER_ROLE_CHANGED',
          entityId: 'user-1',
          beforeValues: JSON.stringify({ role: MemberRole.LOAN_OFFICER }),
          afterValues: JSON.stringify({ role: MemberRole.MANAGER }),
        }),
      );
      expect(result.role).toBe(MemberRole.MANAGER);
    });

    it('should throw NotFoundException when user does not exist', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      await expect(
        service.updateRole('UNKNOWN', MemberRole.ADMIN, { id: 'admin-1', role: MemberRole.ADMIN }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject changing your own role', async () => {
      memberRepo.findOne.mockResolvedValue({ ...staffUser, id: 'admin-1' });

      await expect(
        service.updateRole('LO-001', MemberRole.MANAGER, { id: 'admin-1', role: MemberRole.ADMIN }),
      ).rejects.toThrow(BadRequestException);
      expect(memberRepo.save).not.toHaveBeenCalled();
    });
  });
});
