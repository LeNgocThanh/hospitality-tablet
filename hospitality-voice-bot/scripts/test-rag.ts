import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { RagModule, RagService } from '../libs/rag/src';
import { aiConfig, appConfig } from '../libs/shared/src';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [aiConfig, appConfig],
      envFilePath: ['.env.local', '.env'],
    }),
    RagModule,
  ],
})
class TestAppModule {}

const TEST_QUERIES = [
  // Tiếng Việt
  { q: 'Giá phòng deluxe bao nhiêu?',             lang: 'vi' as const },
  { q: 'Check-in lúc mấy giờ?',                   lang: 'vi' as const },
  { q: 'Cho tôi xem menu món phở',                 lang: 'vi' as const },
  { q: 'Đặt xe đưa đón sân bay giá bao nhiêu?',   lang: 'vi' as const },
  { q: 'WiFi mật khẩu là gì?',                    lang: 'vi' as const },
  { q: 'Nhà hàng có menu chay không?',             lang: 'vi' as const },
  // Tiếng Anh
  { q: 'What is the cancellation policy?',         lang: 'en' as const },
  { q: 'What time is breakfast served?',           lang: 'en' as const },
  { q: 'Do you have vegetarian options?',          lang: 'en' as const },
  { q: 'How much is the deluxe room per night?',   lang: 'en' as const },
  { q: 'Is there an airport transfer service?',    lang: 'en' as const },
  { q: 'What is the WiFi password?',               lang: 'en' as const },
];

async function main() {
  const app     = await NestFactory.createApplicationContext(TestAppModule, { logger: ['error'] });
  const rag     = app.get(RagService);
  const hotelId = process.env.INGEST_HOTEL_ID ?? 'hotel-demo-01';

  console.log(`\n🔍 RAG search test — hotel: ${hotelId}\n`);
  console.log('─'.repeat(72));

  for (const { q, lang } of TEST_QUERIES) {
    const result = await rag.search(q, lang, hotelId);
    const icon   = result.chunks.length > 0 ? '✅' : '⚠️ ';
    const top    = result.chunks[0];

    console.log(`\n${icon} [${lang}] ${q}`);
    if (top) {
      console.log(`   score: ${top.score.toFixed(3)} | cat: ${top.category} | ${top.content.slice(0, 90)}...`);
    } else {
      console.log(`   No results (threshold: ${process.env.RAG_SCORE_THRESHOLD ?? 0.5})`);
    }
  }

  console.log('\n' + '─'.repeat(72) + '\n');
  await app.close();
}

main().catch(err => { console.error(err); process.exit(1); });
