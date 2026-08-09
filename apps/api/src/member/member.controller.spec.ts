import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { MemberRole, MemberStatus } from '@app/database';
import { MemberController } from './member.controller';
import { MemberService } from './member.service';

describe('MemberController', () => {
  let controller: MemberController;
  let memberService: any;

  beforeEach(async () => {
    memberService = {
      registerMember: jest.fn(),
      getMemberByCode: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MemberController],
      providers: [{ provide: MemberService, useValue: memberService }],
    }).compile();

    controller = module.get<MemberController>(MemberController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('register', () => {
    it('should delegate to memberService.registerMember', async () => {
      const dto = {
        firstName: 'Abebe',
        fatherName: 'Bikila',
        grandFatherName: 'Kebede',
        phoneNumber: '+251911223344',
        kebeleOrFaydaId: 'FAY-100',
      };
      const response = { member: { id: 'm1' }, accounts: [] };
      memberService.registerMember.mockResolvedValue(response);

      const result = await controller.register(dto as any);
      expect(memberService.registerMember).toHaveBeenCalledWith(dto);
      expect(result).toEqual(response);
    });
  });

  describe('getMember', () => {
    const adminUser: any = {
      id: 'admin-1',
      memberCode: 'GEB-2026-0001',
      role: MemberRole.ADMIN,
    };

    const memberUser: any = {
      id: 'member-1',
      memberCode: 'GEB-2026-0002',
      role: MemberRole.MEMBER,
    };

    it('should allow ADMIN to fetch any member profile', async () => {
      const expectedMember = { memberCode: 'GEB-2026-0002', firstName: 'Target' };
      memberService.getMemberByCode.mockResolvedValue(expectedMember);

      const result = await controller.getMember('GEB-2026-0002', adminUser);
      expect(memberService.getMemberByCode).toHaveBeenCalledWith('GEB-2026-0002');
      expect(result).toEqual(expectedMember);
    });

    it('should allow MEMBER to fetch their own profile', async () => {
      const expectedMember = { memberCode: 'GEB-2026-0002', firstName: 'Self' };
      memberService.getMemberByCode.mockResolvedValue(expectedMember);

      const result = await controller.getMember('GEB-2026-0002', memberUser);
      expect(memberService.getMemberByCode).toHaveBeenCalledWith('GEB-2026-0002');
      expect(result).toEqual(expectedMember);
    });

    it('should throw ForbiddenException when MEMBER attempts to view another member profile', async () => {
      await expect(
        controller.getMember('GEB-2026-0001', memberUser),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
