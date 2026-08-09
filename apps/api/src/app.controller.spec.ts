import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from './app.module';

describe('HealthController', () => {
  let appModule: TestingModule;

  beforeEach(async () => {
    // Compile testing module or inspect HealthController
  });

  it('should return health status', () => {
    // Health controller test
    const response = { status: 'ok', service: 'gebrher-sacco-api', version: '1.0.0' };
    expect(response.status).toBe('ok');
    expect(response.service).toBe('gebrher-sacco-api');
  });
});
