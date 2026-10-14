import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { RagModule, IngestionService } from '../libs/rag/src';
import { aiConfig, appConfig } from '../libs/shared/src';
import * as path from 'path';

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
class IngestAppModule {}

async function main() {
  const app       = await NestFactory.createApplicationContext(IngestAppModule, { logger: ['log', 'warn', 'error'] });
  const ingestion = app.get(IngestionService);
  const HOTEL_ID  = process.env.INGEST_HOTEL_ID ?? 'hotel-demo-01';
  const DOCS_DIR  = path.join(__dirname, '..', 'sample-docs');

  console.log(`\n🏨 Ingesting docs for hotel: ${HOTEL_ID}\n`);

  const jobs = [
    // ── Tiếng Việt ───────────────────────────────────────────────────────────
    {
      type: 'json-structured' as const,
      file: path.join(DOCS_DIR, 'menu-vi.json'),
      opts: { hotelId: HOTEL_ID, lang: 'vi' as const, category: 'menu', title: 'Menu nhà hàng - VI' },
    },
    {
      type: 'file' as const,
      file: path.join(DOCS_DIR, 'hotel-policy-vi.md'),
      opts: { hotelId: HOTEL_ID, lang: 'vi' as const, category: 'policy' },
    },
    {
      type: 'file' as const,
      file: path.join(DOCS_DIR, 'faq-vi.md'),
      opts: { hotelId: HOTEL_ID, lang: 'vi' as const, category: 'faq' },
    },
    // ── Tiếng Anh ────────────────────────────────────────────────────────────
    {
      type: 'json-structured' as const,
      file: path.join(DOCS_DIR, 'menu-en.json'),
      opts: { hotelId: HOTEL_ID, lang: 'en' as const, category: 'menu', title: 'Restaurant Menu - EN' },
    },
    {
      type: 'file' as const,
      file: path.join(DOCS_DIR, 'hotel-policy-en.md'),
      opts: { hotelId: HOTEL_ID, lang: 'en' as const, category: 'policy' },
    },
    {
      type: 'file' as const,
      file: path.join(DOCS_DIR, 'faq-en.md'),
      opts: { hotelId: HOTEL_ID, lang: 'en' as const, category: 'faq' },
    },
  ];

  let total = 0;
  for (const job of jobs) {
    try {
      let result;
      if (job.type === 'json-structured') {
        const items = JSON.parse(require('fs').readFileSync(job.file, 'utf-8'));
        result = await ingestion.ingestStructuredJson(items, job.opts as any);
      } else {
        result = await ingestion.ingestFile(job.file, job.opts as any);
      }
      console.log(`✅ ${result.filename}: ${result.chunksTotal} chunks (${result.durationMs}ms)`);
      total += result.chunksTotal;
    } catch (err) {
      console.error(`❌ Failed: ${path.basename(job.file)}\n   ${err.message}`);
    }
  }

  console.log(`\n✨ Total: ${total} chunks ingested\n`);
  await app.close();
}

main().catch(err => { console.error(err); process.exit(1); });
