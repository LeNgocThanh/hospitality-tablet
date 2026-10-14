import 'tsconfig-paths/register';

import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app    = await NestFactory.create(AppModule);
  const logger = new Logger('Bootstrap');

  // ── Validation ───────────────────────────────────────────────────────────
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );

  // ── CORS ─────────────────────────────────────────────────────────────────
  app.enableCors({ origin: '*' });

  // ── Swagger ───────────────────────────────────────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Hospitality Voice Bot API')
      .setDescription(
        'Voice chatbot backend cho ngành Nhà hàng - Khách sạn.\n\n' +
        '**Tablet/App**: dùng `X-API-Key` header\n\n' +
        '**Admin dashboard**: POST `/v1/admin/login` → lấy JWT → dùng Bearer token',
      )
      .setVersion('1.0.0')
      .addApiKey({ type: 'apiKey', in: 'header', name: 'X-API-Key' }, 'api-key')
      .addBearerAuth()
      .addTag('Voice Chat', 'Chat endpoints cho tablet/app')
      .addTag('Admin', 'Quản trị — yêu cầu JWT')
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
        tagsSorter:           'alpha',
        operationsSorter:     'alpha',
      },
    });

    logger.log(`Swagger UI: http://localhost:${process.env.PORT ?? 3000}/docs`);
  }

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  logger.log(`Gateway: http://localhost:${port}`);
  logger.log(`Health:  http://localhost:${port}/v1/health`);
}

bootstrap();
