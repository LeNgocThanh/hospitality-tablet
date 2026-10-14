# Testing Guide

## Chạy tests

```bash
# Tất cả unit tests
pnpm test

# Watch mode (chạy lại khi sửa code)
pnpm test:watch

# Với coverage report
pnpm test:cov

# Chỉ chạy 1 file
npx jest libs/scenario --no-coverage

# E2E tests (cần DB/Redis mock, chạy riêng)
pnpm test:e2e
```

## Cấu trúc test

```
libs/
├── rag/src/__tests__/
│   └── text-chunker.spec.ts          (8 tests)
├── stt/src/__tests__/
│   └── stt.service.spec.ts           (7 tests)
├── tts/src/__tests__/
│   ├── tts.service.spec.ts           (8 tests)
│   └── fallback-tts.provider.spec.ts (11 tests)
├── llm/src/__tests__/
│   ├── llm.service.spec.ts           (8 tests)
│   └── fallback-llm.provider.spec.ts (15 tests) — circuit breaker
├── scenario/src/__tests__/
│   ├── scenario-matcher.spec.ts      (16 tests) — trigger matching
│   └── scenario-export.spec.ts       (13 tests) — YAML export/import
├── hotel/src/__tests__/
│   └── hotel.service.spec.ts         (17 tests)
├── analytics/src/__tests__/
│   └── analytics.service.spec.ts     (16 tests)
├── webhook/src/__tests__/
│   └── webhook.service.spec.ts       (13 tests) — HMAC, retry
└── shared/src/__tests__/
    └── session.service.spec.ts       (18 tests) — Redis + in-memory

apps/gateway/src/orchestrator/
└── orchestrator.service.spec.ts      (full pipeline integration)

test/
└── app.e2e-spec.ts                   (HTTP endpoint tests)
```

**Tổng: 177 unit tests, 19 test suites — tất cả pass.**

## Coverage theo module

| Module | Tests | Điểm nhấn |
|---|---|---|
| TextChunker | 8 | Unicode tiếng Việt, paragraph splitting, overlap |
| STT/TTS/LLM Service | 23 | Provider abstraction, error propagation |
| FallbackLlmProvider | 15 | Circuit breaker: open/half-open/close, timeout |
| FallbackTtsProvider | 11 | Cùng logic circuit breaker cho TTS |
| ScenarioMatcher | 16 | Keyword/LLM intent/category triggers, priority sort |
| ScenarioExportService | 13 | YAML round-trip, field alias, validation |
| HotelService | 17 | CRUD, API key generation, settings merge |
| AnalyticsService | 16 | Filter query builder, stats aggregation |
| WebhookService | 13 | HMAC signature, retry schedule, dispatch |
| SessionService | 18 | Redis + in-memory fallback, history trim |
| OrchestratorService | 20+ | Full pipeline, scenario integration, TTS stripping |

## Viết test mới

Pattern chuẩn cho mỗi service — mock dependencies, test behavior không test implementation:

```typescript
const mockDep = { method: jest.fn() };

describe('YourService', () => {
  let service: YourService;

  beforeEach(() => {
    service = new YourService(mockDep as any);
    jest.clearAllMocks();
  });

  describe('methodName()', () => {
    it('mô tả hành vi bằng tiếng Việt', async () => {
      mockDep.method.mockResolvedValue(expectedValue);
      const result = await service.methodName(input);
      expect(result).toEqual(expectedValue);
    });
  });
});
```

## Lưu ý khi mock axios

`webhook.service.ts` và các provider dùng `axios.post(...)` / `axios.get(...)` trực tiếp
(không phải axios instance). Mock đúng cách:

```typescript
import axios from 'axios';
jest.mock('axios');
const mockedPost = axios.post as jest.Mock;

beforeEach(() => {
  mockedPost.mockResolvedValue({ status: 200, data: {} });
});
```

## CI

`.github/workflows/test.yml` tự động chạy:
1. Type check (`tsc --noEmit`)
2. Unit tests với coverage
3. Webpack build verify

Trigger trên mọi push/PR vào `main` và `develop`.
