import { ScenarioExecutor } from '../engine/scenario-executor';
import { ConfigService } from '@nestjs/config';
import { Scenario } from '../entities/scenario.entity';

const mockCreate = jest.fn();

jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: mockCreate,
      },
    },
  }));
});

const mockConfig = {
  get: (key: string) => {
    if (key === 'ai.llm.offline.baseUrl') return 'http://localhost:11434';
    if (key === 'ai.llm.offline.embedModel') return 'nomic-embed-text';
    if (key === 'ai.llm.offline.model') return 'llama3.1';
    if (key === 'ai.rag.qdrant.url') return 'http://localhost:6333';
    if (key === 'ai.rag.qdrant.collectionName') return 'hotel_kb';
    return undefined;
  },
} as ConfigService;

function makeScenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    id: 's1',
    hotelId: 'hotel-1',
    name: 'Travel',
    isActive: true,
    priority: 1,
    triggers: [{ type: 'always' } as any],
    triggerMode: 'any',
    actions: [{ type: 'llm_generate' } as any],
    langs: ['vi'],
    stopOnMatch: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Scenario;
}

describe('ScenarioExecutor', () => {
  let executor: ScenarioExecutor;

  beforeEach(() => {
    mockCreate.mockReset();
    executor = new ScenarioExecutor(mockConfig);
  });

  it('trả lời theo ngôn ngữ user dù scenario langs là vi', async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'I can help you plan a trip.' } }],
    });

    const result = await executor.execute([makeScenario()], {
      userText: 'I want to travel',
      lang: 'en',
      hotelId: 'hotel-1',
      sessionId: 'session-1',
      ragChunks: [],
      llmResponse: '',
      variables: {},
      ctas: [],
      finalText: '',
      matchedScenarios: [],
    });

    expect(result.finalText).toBe('I can help you plan a trip.');
  });

  it('giữ template theo ngôn ngữ user khi inject_template', async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: 'Plan your trip with us.' } }],
    });

    const scenario = makeScenario({
      actions: [
        { type: 'llm_generate' } as any,
        { type: 'inject_template', position: 'after_response', templates: { vi: 'Xem thêm tour', en: 'Watch more tours' } } as any,
      ],
    });

    const result = await executor.execute([scenario], {
      userText: 'I want to travel',
      lang: 'en',
      hotelId: 'hotel-1',
      sessionId: 'session-1',
      ragChunks: [],
      llmResponse: '',
      variables: {},
      ctas: [],
      finalText: '',
      matchedScenarios: [],
    });

    expect(result.finalText).toContain('Watch more tours');
    expect(result.finalText).not.toContain('Xem thêm tour');
  });
});
