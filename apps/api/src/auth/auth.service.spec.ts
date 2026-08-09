import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { MemberEntity, MemberRole, MemberStatus } from '@app/database';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let memberRepo: any;
  let jwtService: any;

  const mockMember: Partial<MemberEntity> = {
    id: 'member-uuid-1',
    memberCode: 'GEB-2026-0001',
    firstName: 'Abebe',
    fatherName: 'Bikila',
    grandFatherName: 'Kebede',
    phoneNumber: '+251911223344',
    kebeleOrFaydaId: 'FAY-12345',
    status: MemberStatus.ACTIVE,
    role: MemberRole.MEMBER,
    passwordHash: '$2a$12$eImiTXuWVxfM37uY4JANjO5E/nI5wM3tE7r5O7l9hB2j/Gq1wK5iO', // hashed "Password123!"
  };

  beforeEach(async () => {
    const createQueryBuilderMock: any = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    memberRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(createQueryBuilderMock),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock-jwt-token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('login', () => {
    it('should successfully authenticate and return a JWT token', async () => {
      const qb = memberRepo.createQueryBuilder();
      const validHash = await bcrypt.hash('Password123!', 10);
      qb.getOne.mockResolvedValue({ ...mockMember, passwordHash: validHash });

      const result = await service.login({
        memberCode: 'GEB-2026-0001',
        password: 'Password123!',
      });

      expect(result).toEqual({
        access_token: 'mock-jwt-token',
        memberCode: 'GEB-2026-0001',
        role: MemberRole.MEMBER,
      });
      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: 'member-uuid-1',
        memberCode: 'GEB-2026-0001',
        role: MemberRole.MEMBER,
      });
    });

    it('should throw UnauthorizedException if member is not found', async () => {
      const qb = memberRepo.createQueryBuilder();
      qb.getOne.mockResolvedValue(null);

      await expect(
        service.login({ memberCode: 'NON-EXISTENT', password: 'Password123!' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if member has no password set', async () => {
      const qb = memberRepo.createQueryBuilder();
      qb.getOne.mockResolvedValue({ ...mockMember, passwordHash: null });

      await expect(
        service.login({ memberCode: 'GEB-2026-0001', password: 'Password123!' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if password does not match', async () => {
      const qb = memberRepo.createQueryBuilder();
      const validHash = await bcrypt.hash('CorrectPassword!', 10);
      qb.getOne.mockResolvedValue({ ...mockMember, passwordHash: validHash });

      await expect(
        service.login({ memberCode: 'GEB-2026-0001', password: 'WrongPassword!' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('setPassword', () => {
    it('should update the member password successfully', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);

      const result = await service.setPassword('GEB-2026-0001', {
        password: 'NewSecurePassword123!',
      });

      expect(memberRepo.findOne).toHaveBeenCalledWith({
        where: { memberCode: 'GEB-2026-0001' },
      });
      expect(memberRepo.update).toHaveBeenCalled();
      expect(result).toEqual({
        message: 'Password updated for member GEB-2026-0001.',
      });
    });

    it('should throw NotFoundException if member code is not found', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      await expect(
        service.setPassword('INVALID-CODE', { password: 'NewSecurePassword123!' }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
