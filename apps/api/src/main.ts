import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Validate required secrets AFTER ConfigModule has loaded .env so that
  // a secret stored only in .env is still detected correctly.
  const config = app.get(ConfigService);
  const jwtSecret = config.get<string>('JWT_SECRET');
  if (!jwtSecret) {
    console.error(
      '[FATAL] JWT_SECRET is not configured. ' +
      'Set it as an environment variable before starting the service.',
    );
    await app.close();
    process.exit(1);
  }

  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.enableCors({ origin: true, credentials: true });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);
  console.log(`Gebrher SACCO API running on port ${port}`);
}
bootstrap();
