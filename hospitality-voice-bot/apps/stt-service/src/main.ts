import { NestFactory } from '@nestjs/core';
import { SttServiceModule } from './stt-service.module';

async function bootstrap() {
  const app = await NestFactory.create(SttServiceModule);
  await app.listen(process.env.port ?? 3000);
}
bootstrap();
