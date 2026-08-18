import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MemberRole } from '@app/database';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: any;

  beforeEach(async () => {
    authService = {
      login: jest.fn(),
      setPassword: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('login', () => {
    it('should delegate login to AuthService', async () => {
      const loginDto = { memberCode: 'GEB-2026-0001', password: 'Password123!' };
      const expectedResponse = {
        access_token: 'signed-jwt',
        memberCode: 'GEB-2026-0001',
        role: 'MEMBER',
      };
      authService.login.mockResolvedValue(expectedResponse);

      const result = await controller.login(loginDto);
      expect(authService.login).toHaveBeenCalledWith(loginDto);
      expect(result).toEqual(expectedResponse);
    });
  });

  describe('setPassword', () => {
    it('should delegate setPassword to AuthService', async () => {
      const setPasswordDto = { password: 'NewPassword123!' };
      const expectedResponse = { message: 'Password updated for member GEB-2026-0001.' };
      authService.setPassword.mockResolvedValue(expectedResponse);

      const currentUser: any = { memberCode: 'GEB-2026-0001', role: MemberRole.MEMBER };
      const result = await controller.setPassword('GEB-2026-0001', setPasswordDto, currentUser);
      expect(authService.setPassword).toHaveBeenCalledWith('GEB-2026-0001', setPasswordDto);
      expect(result).toEqual(expectedResponse);
    });
  });
});
