import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MemberEntity, AccountEntity, MemberStatus, AccountType } from '@app/database';
import { MemberService } from './member.service';
import { RegisterMemberDto } from '../dto/register-member.dto';

describe('MemberService', () => {
  let service: MemberService;
  let memberRepo: any;
  let accountRepo: any;
  let dataSource: any;
  let queryRunner: any;

  const mockMember: Partial<MemberEntity> = {
    id: 'member-1',
    memberCode: 'GEB-2026-0001',
    firstName: 'Taye',
    fatherName: 'Atsbeha',
    grandFatherName: 'Gebre',
    phoneNumber: '+251911000001',
    kebeleOrFaydaId: 'FAY-99999',
    status: MemberStatus.ACTIVE,
  };

  beforeEach(async () => {
    queryRunner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      manager: {
        count: jest.fn().mockResolvedValue(0),
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((entity, data) => data),
        save: jest.fn((entity, data) => {
          if (Array.isArray(data)) {
            return data.map((item, i) => ({ id: `acc-${i + 1}`, ...item }));
          }
          return { id: 'member-1', ...data };
        }),
      },
    };

    memberRepo = {
      findOne: jest.fn(),
    };

    accountRepo = {
      findOne: jest.fn(),
    };

    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(queryRunner),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MemberService,
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: getRepositoryToken(AccountEntity), useValue: accountRepo },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<MemberService>(MemberService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('registerMember', () => {
    const validDto: RegisterMemberDto = {
      firstName: 'Taye',
      fatherName: 'Atsbeha',
      grandFatherName: 'Gebre',
      phoneNumber: '+251911000001',
      kebeleOrFaydaId: 'FAY-99999',
      isSingle: false,
    };

    it('should successfully register a member and provision SHA and SAV accounts', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      const result = await service.registerMember(validDto);

      expect(queryRunner.connect).toHaveBeenCalled();
      expect(queryRunner.startTransaction).toHaveBeenCalled();
      expect(queryRunner.commitTransaction).toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();

      expect(result.member.memberCode).toBe('GEB-2026-0001');
      expect(result.accounts.length).toBe(2);
      expect(result.accounts[0].accountType).toBe(AccountType.SHARE_CAPITAL);
      expect(result.accounts[1].accountType).toBe(AccountType.REGULAR_SAVINGS);
    });

    it('should throw ConflictException if phone number or Fayda ID already exists', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);

      await expect(service.registerMember(validDto)).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException if single applicant has no certificate date', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      const singleDto: RegisterMemberDto = {
        ...validDto,
        isSingle: true,
      };

      await expect(service.registerMember(singleDto)).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if single applicant certificate is older than 6 months', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      const oldDate = new Date();
      oldDate.setMonth(oldDate.getMonth() - 8);

      const singleDto: RegisterMemberDto = {
        ...validDto,
        isSingle: true,
        maritalStatusCertDate: oldDate.toISOString().split('T')[0],
      };

      await expect(service.registerMember(singleDto)).rejects.toThrow(BadRequestException);
    });
  });

  describe('getMemberByCode', () => {
    it('should return member details when member exists', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);

      const result = await service.getMemberByCode('GEB-2026-0001');

      expect(memberRepo.findOne).toHaveBeenCalledWith({
        where: { memberCode: 'GEB-2026-0001' },
        relations: { referredByMember: true },
      });
      expect(result).toEqual(mockMember);
    });

    it('should throw BadRequestException when member is not found', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      await expect(service.getMemberByCode('UNKNOWN')).rejects.toThrow(BadRequestException);
    });
  });
});
