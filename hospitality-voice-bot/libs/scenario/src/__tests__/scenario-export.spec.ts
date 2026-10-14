import * as yaml from 'js-yaml';
import { ScenarioExportService } from '../scenario-export.service';
import { ScenarioService } from '../scenario.service';

const mockScenarioService = {
  findOne: jest.fn(),
  findAll: jest.fn(),
  create:  jest.fn(),
};

describe('ScenarioExportService', () => {
  let service: ScenarioExportService;

  beforeEach(() => {
    service = new ScenarioExportService(mockScenarioService as any as ScenarioService);
    jest.clearAllMocks();
  });

  // ── Export ──────────────────────────────────────────────────────────────────

  describe('exportAll()', () => {
    it('trả về YAML string hợp lệ', async () => {
      mockScenarioService.findAll.mockResolvedValue([
        {
          id: 'id-1', name: 'Du lịch', description: 'Test desc',
          priority: 10, isActive: true, triggerMode: 'any',
          stopOnMatch: false, langs: ['vi'], timeRange: null,
          triggers: [{ type: 'keyword', keywords: ['tour', 'du lịch'] }],
          actions:  [{ type: 'rag_search', categories: ['service'] }],
        },
      ]);

      const result = await service.exportAll('hotel-01');
      expect(typeof result).toBe('string');
      expect(result).toContain('Du lịch');
      expect(result).toContain('tour');
      expect(result).toContain('rag_search');
    });

    it('YAML header có hướng dẫn tiếng Việt', async () => {
      mockScenarioService.findAll.mockResolvedValue([]);
      const result = await service.exportAll('hotel-01');
      expect(result).toContain('KỊCH BẢN TRẢ LỜI');
      expect(result).toContain('HƯỚNG DẪN NHANH');
    });

    it('export nhiều scenarios với separator ---', async () => {
      mockScenarioService.findAll.mockResolvedValue([
        { id: '1', name: 'S1', priority: 10, isActive: true, triggerMode: 'any',
          stopOnMatch: false, langs: [], timeRange: null,
          triggers: [{ type: 'always' }], actions: [{ type: 'llm_generate' }] },
        { id: '2', name: 'S2', priority: 20, isActive: true, triggerMode: 'any',
          stopOnMatch: false, langs: [], timeRange: null,
          triggers: [{ type: 'always' }], actions: [{ type: 'llm_generate' }] },
      ]);
      const result = await service.exportAll('hotel-01');
      expect(result.split('---').length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('exportOne()', () => {
    it('export single scenario', async () => {
      mockScenarioService.findOne.mockResolvedValue({
        id: 'id-1', name: 'Spa', priority: 20, isActive: true,
        triggerMode: 'any', stopOnMatch: false, langs: [], timeRange: null,
        triggers: [{ type: 'keyword', keywords: ['spa'] }],
        actions:  [{ type: 'llm_generate', systemPrompt: 'Bạn là tư vấn viên spa.' }],
      });
      const result = await service.exportOne('id-1');
      expect(result).toContain('Spa');
      expect(result).toContain('tư vấn viên spa');
    });
  });

  // ── Import ──────────────────────────────────────────────────────────────────

  describe('importYaml()', () => {
    const validYaml = `
name: "Du lịch & Tour"
priority: 10
active: true
trigger_mode: "any"
triggers:
  - type: keyword
    keywords:
      - "tour"
      - "du lịch"
actions:
  - type: rag_search
    search_in: ["service"]
  - type: llm_generate
`;

    it('import thành công', async () => {
      mockScenarioService.create.mockResolvedValue({ id: 'new-id' });
      const result = await service.importYaml('hotel-01', validYaml);
      expect(result.imported).toBe(1);
      expect(result.skipped).toBe(0);
      expect(result.errors).toHaveLength(0);
      expect(mockScenarioService.create).toHaveBeenCalledWith(
        'hotel-01',
        expect.objectContaining({ name: 'Du lịch & Tour', priority: 10 }),
      );
    });

    it('import array of scenarios', async () => {
      mockScenarioService.create.mockResolvedValue({ id: 'new-id' });
      const multiYaml = `
- name: "Scenario A"
  priority: 10
  trigger_mode: "any"
  triggers:
    - type: always
  actions:
    - type: llm_generate

- name: "Scenario B"
  priority: 20
  trigger_mode: "any"
  triggers:
    - type: always
  actions:
    - type: llm_generate
`;
      const result = await service.importYaml('hotel-01', multiYaml);
      expect(result.imported).toBe(2);
    });

    it('throw BadRequestException khi YAML không hợp lệ', async () => {
      await expect(service.importYaml('hotel-01', '{ invalid yaml :')).rejects.toThrow();
    });

    it('bỏ qua item thiếu name và báo lỗi', async () => {
      const badYaml = `
trigger_mode: "any"
triggers:
  - type: always
actions:
  - type: llm_generate
`;
      const result = await service.importYaml('hotel-01', badYaml);
      expect(result.skipped).toBe(1);
      expect(result.errors[0]).toContain('name');
    });

    it('bỏ qua item thiếu triggers', async () => {
      const noTriggerYaml = `
name: "Test"
trigger_mode: "any"
actions:
  - type: llm_generate
`;
      const result = await service.importYaml('hotel-01', noTriggerYaml);
      expect(result.skipped).toBe(1);
      expect(result.errors[0]).toContain('triggers');
    });

    it('convert YAML field names sang ScenarioConfig đúng', async () => {
      mockScenarioService.create.mockResolvedValue({ id: 'x' });
      await service.importYaml('hotel-01', validYaml);

      const call = mockScenarioService.create.mock.calls[0][1];
      expect(call.triggers[0].type).toBe('keyword');
      expect(call.triggers[0].keywords).toContain('tour');
      expect(call.actions[0].type).toBe('rag_search');
      expect(call.actions[0].categories).toContain('service');
    });

    it('hỗ trợ field alias — search_in = categories', async () => {
      mockScenarioService.create.mockResolvedValue({ id: 'x' });
      const yamlWithAlias = `
name: "Test alias"
trigger_mode: "any"
triggers:
  - type: always
actions:
  - type: rag_search
    search_in: ["menu", "faq"]
`;
      await service.importYaml('hotel-01', yamlWithAlias);
      const call = mockScenarioService.create.mock.calls[0][1];
      expect(call.actions[0].categories).toEqual(['menu', 'faq']);
    });

    it('export → import round-trip cho ra cùng dữ liệu', async () => {
      const original = {
        id: 'x', name: 'Round Trip', description: 'Test',
        priority: 15, isActive: true, triggerMode: 'any' as const,
        stopOnMatch: false, langs: ['vi', 'en'], timeRange: null,
        triggers: [{ type: 'keyword' as const, keywords: ['test'], matchAll: false, langs: [] }],
        actions:  [{
          type: 'inject_template' as const,
          position: 'after_response' as const,
          templates: { vi: 'Xin chào {{bot_text}}', en: 'Hello {{bot_text}}' },
        }],
      };

      mockScenarioService.findOne.mockResolvedValue(original);
      const exported = await service.exportOne('x');

      mockScenarioService.create.mockResolvedValue({ id: 'new' });
      await service.importYaml('hotel-01', exported);

      const imported = mockScenarioService.create.mock.calls[0][1];
      expect(imported.name).toBe('Round Trip');
      expect(imported.priority).toBe(15);
      expect(imported.langs).toEqual(['vi', 'en']);
      expect(imported.triggers[0].keywords).toContain('test');
      expect(imported.actions[0].templates?.vi).toContain('bot_text');
    });
  });

  // ── YAML content quality ────────────────────────────────────────────────────

  describe('YAML content quality', () => {
    it('có comments tiếng Việt giải thích các field quan trọng', async () => {
      mockScenarioService.findAll.mockResolvedValue([{
        id: '1', name: 'S1', priority: 10, isActive: true, triggerMode: 'any',
        stopOnMatch: false, langs: [], timeRange: null,
        triggers: [{ type: 'keyword', keywords: ['test'] }],
        actions:  [{ type: 'rag_search' }, { type: 'llm_generate' }],
      }]);
      const result = await service.exportAll('hotel-01');
      expect(result).toContain('# ');  // có comments
      expect(result).toContain('Độ ưu tiên');
      expect(result).toContain('ĐIỀU KIỆN KÍCH HOẠT');
      expect(result).toContain('CÁC BƯỚC XỬ LÝ');
    });

    it('inject_template export đúng với multilang', async () => {
      mockScenarioService.findAll.mockResolvedValue([{
        id: '1', name: 'S1', priority: 10, isActive: true, triggerMode: 'any',
        stopOnMatch: false, langs: [], timeRange: null,
        triggers: [{ type: 'always' }],
        actions: [{
          type: 'inject_template',
          position: 'after_response',
          templates: { vi: '🎬 Link: {{cta_url}}', en: '🎬 Video: {{cta_url}}' },
        }],
      }]);
      const result = await service.exportAll('hotel-01');
      expect(result).toContain('vi:');
      expect(result).toContain('en:');
      expect(result).toContain('cta_url');
    });
  });
});
