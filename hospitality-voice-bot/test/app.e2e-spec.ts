import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { ConfigModule } from '@nestjs/config';
import { aiConfig, appConfig, sessionConfig, authConfig } from '@app/shared';

// ─── Mock tất cả external services ───────────────────────────────────────────

jest.mock('axios', () => ({
  default: {
    get:  jest.fn(),
    post: jest.fn(),
  },
  get:  jest.fn(),
  post: jest.fn(),
}));

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => ({
    connect:    jest.fn().mockResolvedValue(undefined),
    get:        jest.fn().mockResolvedValue(null),
    set:        jest.fn().mockResolvedValue('OK'),
    del:        jest.fn().mockResolvedValue(1),
    ttl:        jest.fn().mockResolvedValue(1800),
    disconnect: jest.fn(),
  }));
});

jest.mock('@qdrant/qdrant-js', () => ({
  QdrantClient: jest.fn().mockImplementation(() => ({
    search:          jest.fn().mockResolvedValue([]),
    upsert:          jest.fn().mockResolvedValue({}),
    getCollections:  jest.fn().mockResolvedValue({ collections: [] }),
    getCollection:   jest.fn().mockResolvedValue({}),
    createCollection: jest.fn().mockResolvedValue({}),
    delete:          jest.fn().mockResolvedValue({}),
  })),
}));

jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: jest.fn().mockResolvedValue({
          choices: [{ message: { content: 'Phòng Deluxe giá 1.800.000 VNĐ/đêm.' } }],
          usage:   { total_tokens: 50 },
        }),
      },
    },
    models: { list: jest.fn().mockResolvedValue({ data: [{ id: 'qwen2.5:7b' }] }) },
  }));
});

// Mock TypeORM
const mockRepo = {
  find:         jest.fn().mockResolvedValue([]),
  findOne:      jest.fn().mockResolvedValue(null),
  findAndCount: jest.fn().mockResolvedValue([[], 0]),
  save:         jest.fn().mockImplementation(e => Promise.resolve({ id: 'mock-id', ...e })),
  create:       jest.fn().mockImplementation(e => e),
  count:        jest.fn().mockResolvedValue(0),
  update:       jest.fn().mockResolvedValue({}),
  delete:       jest.fn().mockResolvedValue({}),
  createQueryBuilder: jest.fn().mockReturnValue({
    select: jest.fn().mockReturnThis(),
    where:  jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy:  jest.fn().mockReturnThis(),
    orderBy:  jest.fn().mockReturnThis(),
    take:     jest.fn().mockReturnThis(),
    skip:     jest.fn().mockReturnThis(),
    getRawOne:      jest.fn().mockResolvedValue({ total: 0 }),
    getRawMany:     jest.fn().mockResolvedValue([]),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  }),
};

jest.mock('@nestjs/typeorm', () => ({
  TypeOrmModule: {
    forRootAsync:    () => ({ module: class FakeOrm {}, imports: [], providers: [] }),
    forFeature:      () => ({ module: class FakeFeature {}, imports: [], providers: [] }),
  },
  InjectRepository: () => () => {},
  getRepositoryToken: (e: any) => `${e.name}Repository`,
}));

// ─── Piper HTTP mock ──────────────────────────────────────────────────────────

const axiosMock = require('axios');
axiosMock.default.post.mockImplementation((url: string) => {
  if (url.includes('/synthesize')) {
    return Promise.resolve({
      data: { audio_b64: Buffer.from('fake-wav').toString('base64'), sample_rate: 22050, voice: 'vi' },
    });
  }
  if (url.includes('/api/embeddings')) {
    return Promise.resolve({ data: { embedding: new Array(1024).fill(0.1) } });
  }
  if (url.includes('/v1/audio/transcriptions')) {
    return Promise.resolve({ data: { text: 'Giá phòng Deluxe bao nhiêu?', language: 'vi' } });
  }
  return Promise.resolve({ data: {} });
});

axiosMock.default.get.mockImplementation((url: string) => {
  if (url.includes('/health'))     return Promise.resolve({ data: { status: 'ok' } });
  if (url.includes('/api/tags'))   return Promise.resolve({ data: { models: [{ name: 'qwen2.5:7b' }] } });
  if (url.includes('/collections')) return Promise.resolve({ data: { result: { collections: [] } } });
  return Promise.resolve({ data: {} });
});

// ─── Bootstrap app ────────────────────────────────────────────────────────────

async function createTestApp() {
  // Lazy import để mock có hiệu lực trước
  const { AppModule } = await import('../../app.module');

  const module: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
  .overrideProvider('HotelRepository')
  .useValue(mockRepo)
  .overrideProvider('ApiKeyRepository')
  .useValue(mockRepo)
  .overrideProvider('ConversationRepository')
  .useValue(mockRepo)
  .overrideProvider('WebhookRepository')
  .useValue(mockRepo)
  .overrideProvider('WebhookDeliveryRepository')
  .useValue(mockRepo)
  .overrideProvider('ScenarioRepository')
  .useValue(mockRepo)
  .compile();

  const app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  return app;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('Gateway E2E', () => {
  let app: INestApplication;
  let jwtToken: string;

  beforeAll(async () => {
    process.env.API_KEYS = 'test-api-key-e2e:hotel-demo-01';
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = 'admin123';
    process.env.JWT_SECRET = 'test-secret-min-32-chars-for-e2e';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.NODE_ENV = 'test';

    app = await createTestApp();
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  // ── Health ──────────────────────────────────────────────────────────────────

  describe('GET /v1/health', () => {
    it('200 không cần auth', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/health')
        .expect(200);

      expect(res.body).toHaveProperty('stt');
      expect(res.body).toHaveProperty('tts');
      expect(res.body).toHaveProperty('llm');
      expect(res.body).toHaveProperty('rag');
    });
  });

  // ── Auth ────────────────────────────────────────────────────────────────────

  describe('POST /v1/admin/login', () => {
    it('200 với credentials đúng', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/admin/login')
        .send({ username: 'admin', password: 'admin123' })
        .expect(200);

      expect(res.body).toHaveProperty('accessToken');
      jwtToken = res.body.accessToken;
    });

    it('401 với password sai', async () => {
      await request(app.getHttpServer())
        .post('/v1/admin/login')
        .send({ username: 'admin', password: 'wrong' })
        .expect(401);
    });

    it('400 khi thiếu password', async () => {
      await request(app.getHttpServer())
        .post('/v1/admin/login')
        .send({ username: 'admin' })
        .expect(400);
    });
  });

  // ── Chat API Key ─────────────────────────────────────────────────────────────

  describe('POST /v1/chat', () => {
    it('200 với API key hợp lệ + text', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/chat')
        .set('X-API-Key', 'test-api-key-e2e')
        .send({
          text:      'Giá phòng bao nhiêu?',
          sessionId: 'e2e-sess-1',
          hotelId:   'hotel-demo-01',
        })
        .expect(200);

      expect(res.body).toHaveProperty('text');
      expect(res.body).toHaveProperty('audioB64');
      expect(res.body).toHaveProperty('lang');
      expect(res.body).toHaveProperty('sessionId', 'e2e-sess-1');
      expect(res.body).toHaveProperty('meta');
      expect(res.body.meta).toHaveProperty('totalDurationMs');
    });

    it('401 khi thiếu API key', async () => {
      await request(app.getHttpServer())
        .post('/v1/chat')
        .send({ text: 'test', sessionId: 's', hotelId: 'h' })
        .expect(401);
    });

    it('401 với API key sai', async () => {
      await request(app.getHttpServer())
        .post('/v1/chat')
        .set('X-API-Key', 'invalid-key-xyz')
        .send({ text: 'test', sessionId: 's', hotelId: 'h' })
        .expect(401);
    });

    it('400 khi thiếu sessionId', async () => {
      await request(app.getHttpServer())
        .post('/v1/chat')
        .set('X-API-Key', 'test-api-key-e2e')
        .send({ text: 'test', hotelId: 'hotel-demo-01' })
        .expect(400);
    });

    it('hotelId auto-fill từ API key mapping', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/chat')
        .set('X-API-Key', 'test-api-key-e2e')
        .send({ text: 'test', sessionId: 's-auto' })  // không cần hotelId
        .expect(200);

      expect(res.body.text).toBeTruthy();
    });

    it('response có meta.llmProvider', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/chat')
        .set('X-API-Key', 'test-api-key-e2e')
        .send({ text: 'test', sessionId: 's-meta', hotelId: 'hotel-demo-01' })
        .expect(200);

      expect(res.body.meta.llmProvider).toBeTruthy();
    });
  });

  // ── Session ─────────────────────────────────────────────────────────────────

  describe('Session endpoints', () => {
    it('GET /v1/session/:id — trả về session info', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/session/e2e-sess-1')
        .set('X-API-Key', 'test-api-key-e2e')
        .expect(200);

      expect(res.body).toHaveProperty('turns');
      expect(res.body).toHaveProperty('exists');
    });

    it('DELETE /v1/session/:id — 204', async () => {
      await request(app.getHttpServer())
        .delete('/v1/session/e2e-sess-1')
        .set('X-API-Key', 'test-api-key-e2e')
        .expect(204);
    });
  });

  // ── Admin endpoints ──────────────────────────────────────────────────────────

  describe('Admin endpoints (JWT)', () => {
    beforeAll(async () => {
      if (!jwtToken) {
        const res = await request(app.getHttpServer())
          .post('/v1/admin/login')
          .send({ username: 'admin', password: 'admin123' });
        jwtToken = res.body.accessToken;
      }
    });

    it('GET /v1/admin/hotels — 200', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/admin/hotels')
        .set('Authorization', `Bearer ${jwtToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
    });

    it('GET /v1/admin/hotels — 401 khi không có token', async () => {
      await request(app.getHttpServer())
        .get('/v1/admin/hotels')
        .expect(401);
    });

    it('POST /v1/admin/hotels — tạo hotel mới', async () => {
      mockRepo.findOne.mockResolvedValueOnce(null);
      mockRepo.save.mockResolvedValueOnce({
        id: 'h1', slug: 'test-hotel', name: 'Test Hotel',
        isActive: true, supportedLangs: ['vi', 'en'], settings: {},
      });

      const res = await request(app.getHttpServer())
        .post('/v1/admin/hotels')
        .set('Authorization', `Bearer ${jwtToken}`)
        .send({ slug: 'test-hotel', name: 'Test Hotel' })
        .expect(201);

      expect(res.body.slug).toBe('test-hotel');
    });

    it('GET /v1/admin/me — trả về admin info', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/admin/me')
        .set('Authorization', `Bearer ${jwtToken}`)
        .expect(200);

      expect(res.body.username).toBe('admin');
      expect(res.body.role).toBe('admin');
    });
  });

  // ── Rate limiting ────────────────────────────────────────────────────────────

  describe('Rate limiting', () => {
    it('health endpoint không bị rate limit', async () => {
      for (let i = 0; i < 5; i++) {
        await request(app.getHttpServer()).get('/v1/health').expect(200);
      }
    });
  });

  // ── RAG ingestion ────────────────────────────────────────────────────────────

  describe('POST /v1/rag/ingest', () => {
    it('201 với chunks hợp lệ', async () => {
      const res = await request(app.getHttpServer())
        .post('/v1/rag/ingest')
        .set('X-API-Key', 'test-api-key-e2e')
        .send({
          hotelId:    'hotel-demo-01',
          lang:       'vi',
          category:   'menu',
          documentId: 'doc-e2e-001',
          chunks:     ['Phở bò đặc biệt giá 95.000 VNĐ', 'Cơm tấm sườn bì chả giá 85.000 VNĐ'],
        })
        .expect(201);

      expect(res.body.success).toBe(true);
    });

    it('400 khi thiếu hotelId', async () => {
      await request(app.getHttpServer())
        .post('/v1/rag/ingest')
        .set('X-API-Key', 'test-api-key-e2e')
        .send({ lang: 'vi', category: 'menu', documentId: 'doc-1', chunks: ['test'] })
        .expect(400);
    });
  });
});
