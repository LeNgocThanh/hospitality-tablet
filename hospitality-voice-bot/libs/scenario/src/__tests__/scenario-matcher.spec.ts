import { ScenarioMatcher } from '../engine/scenario-matcher';
import { ConfigService } from '@nestjs/config';
import { Scenario } from '../entities/scenario.entity';

// Mock Ollama LLM call
jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: jest.fn().mockResolvedValue({
          choices: [{
            message: {
              content: '{"intents":[{"name":"travel_inquiry","confidence":0.92,"matchedSignals":["du lich"],"reason":"explicit travel request"}]}',
            },
          }],
        }),
      },
    },
  }));
});

const mockConfig = {
  get: (key: string, def?: any) => {
    const map: Record<string, any> = {
      'ai.llm.offline.baseUrl': 'http://localhost:11434',
      'ai.llm.offline.model':   'qwen2.5:7b',
    };
    return map[key] ?? def;
  },
};

function makeScenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    id:          'test-id',
    hotelId:     'hotel-01',
    name:        'Test Scenario',
    description: '',
    isActive:    true,
    priority:    10,
    triggers:    [],
    triggerMode: 'any',
    actions:     [],
    langs:       [],
    timeRange:   null,
    stopOnMatch: false,
    matchCount:  0,
    lastMatchedAt: null,
    createdAt:   new Date(),
    updatedAt:   new Date(),
    ...overrides,
  } as Scenario;
}

describe('ScenarioMatcher', () => {
  let matcher: ScenarioMatcher;

  beforeEach(() => {
    matcher = new ScenarioMatcher(mockConfig as any as ConfigService);
  });

  describe('keyword trigger', () => {
    it('match khi câu hỏi chứa keyword', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'keyword', keywords: ['tour', 'du lịch'], matchAll: false }],
      });
      const result = await matcher.findMatching('Tôi muốn đi tour Hội An', 'vi', [], [scenario]);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('test-id');
    });

    it('không match khi không chứa keyword', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'keyword', keywords: ['spa', 'massage'], matchAll: false }],
      });
      const result = await matcher.findMatching('Giá phòng bao nhiêu?', 'vi', [], [scenario]);
      expect(result).toHaveLength(0);
    });

    it('match case-insensitive', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'keyword', keywords: ['TOUR'], matchAll: false }],
      });
      const result = await matcher.findMatching('Tôi muốn đi tour', 'vi', [], [scenario]);
      expect(result).toHaveLength(1);
    });

    it('matchAll=true cần tất cả keywords', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'keyword', keywords: ['tour', 'hội an'], matchAll: true }],
      });
      const r1 = await matcher.findMatching('tour đà nẵng', 'vi', [], [scenario]);
      expect(r1).toHaveLength(0);  // thiếu "hội an"

      const r2 = await matcher.findMatching('tour hội an', 'vi', [], [scenario]);
      expect(r2).toHaveLength(1);
    });

    it('giới hạn theo ngôn ngữ', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'keyword', keywords: ['tour'], langs: ['en'], matchAll: false }],
      });
      const r1 = await matcher.findMatching('tôi muốn đi tour', 'vi', [], [scenario]);
      expect(r1).toHaveLength(0);  // lang không match

      const r2 = await matcher.findMatching('I want a tour', 'en', [], [scenario]);
      expect(r2).toHaveLength(1);
    });
  });

  describe('rag_category trigger', () => {
    it('match khi RAG trả về chunk từ category đúng', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'rag_category', categories: ['menu'] }],
      });
      const result = await matcher.findMatching('Hôm nay có gì?', 'vi', ['menu', 'faq'], [scenario]);
      expect(result).toHaveLength(1);
    });

    it('không match khi RAG category khác', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'rag_category', categories: ['room'] }],
      });
      const result = await matcher.findMatching('menu', 'vi', ['menu'], [scenario]);
      expect(result).toHaveLength(0);
    });
  });

  describe('always trigger', () => {
    it('luôn match', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'always' }],
      });
      const result = await matcher.findMatching('bất kỳ câu hỏi gì', 'vi', [], [scenario]);
      expect(result).toHaveLength(1);
    });
  });

  describe('llm_intent trigger guard', () => {
    it('does not match travel intent for room price/service question', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'llm_intent', intentNames: ['travel_inquiry', 'tour_booking'] }],
      });

      const result = await matcher.findMatching('toi muon hoi gia, dich vu phong Deluxe', 'vi', [], [scenario]);

      expect(result).toHaveLength(0);
    });

    it('matches travel intent when travel signal is explicit', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'llm_intent', intentNames: ['travel_inquiry', 'tour_booking'] }],
      });

      const result = await matcher.findMatching('toi muon di du lich', 'vi', [], [scenario]);

      expect(result).toHaveLength(1);
    });

    it('does not match when confidence is below trigger threshold', async () => {
      const scenario = makeScenario({
        triggers: [{ type: 'llm_intent', intentNames: ['travel_inquiry'], minConfidence: 0.95 }],
      });

      const result = await matcher.findMatching('toi muon di du lich', 'vi', [], [scenario]);

      expect(result).toHaveLength(0);
    });
  });

  describe('priority sorting', () => {
    it('sắp xếp theo priority tăng dần', async () => {
      const s1 = makeScenario({ id: 's1', priority: 30, triggers: [{ type: 'always' }] });
      const s2 = makeScenario({ id: 's2', priority: 10, triggers: [{ type: 'always' }] });
      const s3 = makeScenario({ id: 's3', priority: 20, triggers: [{ type: 'always' }] });

      const result = await matcher.findMatching('test', 'vi', [], [s1, s2, s3]);
      expect(result.map(r => r.id)).toEqual(['s2', 's3', 's1']);
    });
  });

  describe('inactive + lang filter', () => {
    it('bỏ qua scenario không active', async () => {
      const scenario = makeScenario({
        isActive: false,
        triggers: [{ type: 'always' }],
      });
      const result = await matcher.findMatching('test', 'vi', [], [scenario]);
      expect(result).toHaveLength(0);
    });

    it('bỏ qua khi ngôn ngữ không trong danh sách', async () => {
      const scenario = makeScenario({
        langs:    ['en', 'zh'],
        triggers: [{ type: 'always' }],
      });
      const result = await matcher.findMatching('test', 'vi', [], [scenario]);
      expect(result).toHaveLength(0);
    });
  });

  describe('triggerMode', () => {
    it('mode any — 1 trigger match là đủ', async () => {
      const scenario = makeScenario({
        triggerMode: 'any',
        triggers: [
          { type: 'keyword', keywords: ['spa'] },
          { type: 'keyword', keywords: ['tour'] },
        ],
      });
      const result = await matcher.findMatching('tôi muốn spa', 'vi', [], [scenario]);
      expect(result).toHaveLength(1);
    });

    it('mode all — tất cả triggers phải match', async () => {
      const scenario = makeScenario({
        triggerMode: 'all',
        triggers: [
          { type: 'keyword', keywords: ['spa'] },
          { type: 'rag_category', categories: ['service'] },
        ],
      });
      // Chỉ có keyword match, không có rag category
      const r1 = await matcher.findMatching('spa', 'vi', ['menu'], [scenario]);
      expect(r1).toHaveLength(0);

      // Cả 2 match
      const r2 = await matcher.findMatching('spa', 'vi', ['service'], [scenario]);
      expect(r2).toHaveLength(1);
    });
  });
});
