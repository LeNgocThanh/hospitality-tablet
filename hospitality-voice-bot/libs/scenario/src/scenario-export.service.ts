import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import * as yaml from 'js-yaml';
import { ScenarioService } from './scenario.service';
import { ScenarioConfig } from './scenario.types';

/**
 * YAML format thân thiện — có comments giải thích từng field
 * Người dùng không cần biết code vẫn có thể đọc và chỉnh sửa
 */
@Injectable()
export class ScenarioExportService {
  private readonly logger = new Logger(ScenarioExportService.name);

  constructor(private readonly scenarios: ScenarioService) {}

  // ─── Export ────────────────────────────────────────────────────────────────

  async exportOne(id: string): Promise<string> {
    const scenario = await this.scenarios.findOne(id);
    return this._toYaml([scenario as any]);
  }

  async exportAll(hotelId: string): Promise<string> {
    const list = await this.scenarios.findAll(hotelId);
    return this._toYaml(list as any[]);
  }

  // ─── Import ────────────────────────────────────────────────────────────────

  async importYaml(hotelId: string, yamlContent: string): Promise<{
    imported: number;
    skipped:  number;
    errors:   string[];
  }> {
    let raw: any;
    try {
      raw = yaml.load(yamlContent);
    } catch (e: any) {
      throw new BadRequestException(`YAML không hợp lệ: ${e.message}`);
    }

    // Hỗ trợ cả single object và array
    const items: any[] = Array.isArray(raw)
      ? raw
      : raw?.scenarios ?? [raw];

    let imported = 0;
    let skipped  = 0;
    const errors: string[] = [];

    for (const item of items) {
      try {
        this._validate(item);
        const config = this._fromYamlItem(item);
        await this.scenarios.create(hotelId, config, 'import');
        imported++;
      } catch (e: any) {
        errors.push(`"${item?.name ?? 'unknown'}": ${e.message}`);
        skipped++;
      }
    }

    this.logger.log(`Import: ${imported} success, ${skipped} skipped`);
    return { imported, skipped, errors };
  }

  // ─── YAML builder có comments ─────────────────────────────────────────────

  private _toYaml(scenarios: any[]): string {
    const header = this._header();
    const docs   = scenarios.map(s => this._scenarioToYamlDoc(s)).join('\n---\n\n');
    return `${header}\n---\n\n${docs}`;
  }

  private _header(): string {
    return `# ═══════════════════════════════════════════════════════════════
# KỊCH BẢN TRẢ LỜI — Voice Bot Hospitality
# ═══════════════════════════════════════════════════════════════
#
# File này chứa cấu hình kịch bản cho chatbot khách sạn.
# Bạn có thể chỉnh sửa trực tiếp và import lại vào hệ thống.
# export_schema_version: 1
#
# HƯỚNG DẪN NHANH:
#   • Mỗi kịch bản bắt đầu bằng dòng "---"
#   • priority: số nhỏ hơn = ưu tiên cao hơn (chạy trước)
#   • triggers: điều kiện để kịch bản được kích hoạt
#   • actions: thứ tự các bước xử lý khi kịch bản match
#
# LOẠI TRIGGER:
#   keyword      — kích hoạt khi câu hỏi chứa từ khoá
#   llm_intent   — AI phân loại ý định câu hỏi
#   rag_category — kích hoạt khi tìm thấy dữ liệu từ category
#   always       — luôn luôn kích hoạt (dùng cho kịch bản mặc định)
#
# LOẠI ACTION:
#   rag_search       — tìm kiếm trong cơ sở kiến thức
#   llm_generate     — AI tạo câu trả lời
#   inject_template  — chèn text/link vào câu trả lời
#   append_cta       — thêm nút bấm (xem video, đặt phòng, gọi điện...)
#   set_variable     — đặt biến dùng trong template {{tên_biến}}
#   webhook_call     — gọi API bên ngoài
#
# Xem thêm tại: https://docs.vbot.ai/scenarios
# ═══════════════════════════════════════════════════════════════`;
  }

  private _scenarioToYamlDoc(s: any): string {
    const lines: string[] = [];

    // ── Metadata ──────────────────────────────────────────────────────────────
    lines.push(`# ─── Kịch bản: ${s.name} ${'─'.repeat(Math.max(0, 50 - s.name.length))}`);
    lines.push(`export_schema_version: 1`);
    lines.push(`name: "${s.name}"`);
    if (s.description) {
      lines.push(`description: "${s.description}"`);
    }
    lines.push('');

    lines.push('# Độ ưu tiên — số nhỏ hơn chạy trước (1 = cao nhất, 999 = thấp nhất)');
    lines.push(`priority: ${s.priority}`);
    lines.push('');

    lines.push('# Trạng thái — true: đang bật, false: tạm tắt');
    lines.push(`active: ${s.isActive}`);
    lines.push('');

    if (s.langs?.length > 0) {
      lines.push('# Ngôn ngữ áp dụng — để trống hoặc xóa dòng này = tất cả ngôn ngữ');
      lines.push(`languages: [${s.langs.map((l: string) => `"${l}"`).join(', ')}]`);
      lines.push('');
    }

    if (s.timeRange) {
      lines.push('# Chỉ hoạt động trong khung giờ này');
      lines.push('time_range:');
      lines.push(`  from: "${s.timeRange.start}"   # Giờ bắt đầu (HH:MM)`);
      lines.push(`  to:   "${s.timeRange.end}"   # Giờ kết thúc (HH:MM)`);
      lines.push(`  timezone: "${s.timeRange.timezone}"`);
      lines.push('');
    }

    // ── Triggers ──────────────────────────────────────────────────────────────
    lines.push('# ─── ĐIỀU KIỆN KÍCH HOẠT ─────────────────────────────────────');
    lines.push(`# trigger_mode: "any" = 1 điều kiện đúng là kích hoạt`);
    lines.push(`#               "all" = tất cả điều kiện phải đúng`);
    lines.push(`trigger_mode: "${s.triggerMode}"`);
    lines.push('');
    lines.push('triggers:');

    for (const t of s.triggers ?? []) {
      if (t.type === 'keyword') {
        lines.push(`  - type: keyword`);
        lines.push(`    # Danh sách từ khoá — bot sẽ kích hoạt khi câu hỏi chứa 1 trong các từ này`);
        lines.push(`    keywords:`);
        for (const kw of t.keywords ?? []) {
          lines.push(`      - "${kw}"`);
        }
        if (t.langs?.length > 0) {
          lines.push(`    # Chỉ áp dụng cho các ngôn ngữ này`);
          lines.push(`    languages: [${t.langs.map((l: string) => `"${l}"`).join(', ')}]`);
        }
        if (t.matchAll) {
          lines.push(`    match_all: true   # true = phải có TẤT CẢ từ khoá, false = có 1 là đủ`);
        }
      } else if (t.type === 'llm_intent') {
        lines.push(`  - type: llm_intent`);
        lines.push(`    # AI sẽ phân loại câu hỏi vào các nhóm ý định này`);
        lines.push(`    intents:`);
        for (const i of t.intentNames ?? []) {
          lines.push(`      - "${i}"`);
        }
        if (typeof t.minConfidence === 'number') {
          lines.push(`    min_confidence: ${t.minConfidence}`);
        }
      } else if (t.type === 'rag_category') {
        lines.push(`  - type: rag_category`);
        lines.push(`    # Kích hoạt khi tìm thấy dữ liệu từ các danh mục này`);
        lines.push(`    categories: [${(t.categories ?? []).map((c: string) => `"${c}"`).join(', ')}]`);
      } else if (t.type === 'always') {
        lines.push(`  - type: always   # Luôn kích hoạt cho mọi câu hỏi`);
      }
      lines.push('');
    }

    // ── Stop on match ──────────────────────────────────────────────────────────
    if (s.stopOnMatch) {
      lines.push('# Dừng sau khi match — không chạy kịch bản ưu tiên thấp hơn');
      lines.push('stop_after_this: true');
      lines.push('');
    }

    // ── Actions ───────────────────────────────────────────────────────────────
    lines.push('# ─── CÁC BƯỚC XỬ LÝ (chạy theo thứ tự từ trên xuống) ─────────');
    lines.push('actions:');

    for (let i = 0; i < (s.actions ?? []).length; i++) {
      const a   = s.actions[i];
      const num = `${i + 1}.`;

      if (a.type === 'rag_search') {
        lines.push(`  # ${num} Tìm kiếm trong cơ sở kiến thức`);
        lines.push(`  - type: rag_search`);
        if (a.categories?.length > 0) {
          lines.push(`    # Chỉ tìm trong các danh mục: menu, policy, faq, room, service, general`);
          lines.push(`    search_in: [${a.categories.map((c: string) => `"${c}"`).join(', ')}]`);
        }
        if (a.topK && a.topK !== 4) {
          lines.push(`    max_results: ${a.topK}   # Số kết quả tối đa (mặc định: 4)`);
        }

      } else if (a.type === 'llm_generate') {
        lines.push(`  # ${num} AI tạo câu trả lời`);
        lines.push(`  - type: llm_generate`);
        if (a.systemPrompt) {
          lines.push(`    # Hướng dẫn cho AI — {{lang}} sẽ được thay bằng ngôn ngữ thực tế`);
          lines.push(`    prompt: |`);
          for (const line of a.systemPrompt.split('\n')) {
            lines.push(`      ${line}`);
          }
        }
        if (a.temperature !== undefined && a.temperature !== 0.7) {
          lines.push(`    creativity: ${a.temperature}   # 0.0 = chính xác, 1.0 = sáng tạo (mặc định: 0.7)`);
        }

      } else if (a.type === 'inject_template') {
        const posLabel: Record<string, string> = {
          after_response:   'sau',
          before_response:  'trước',
          replace_response: 'thay thế',
        };
        lines.push(`  # ${num} Chèn nội dung ${posLabel[a.position] ?? a.position} câu trả lời của AI`);
        lines.push(`  - type: inject_template`);
        lines.push(`    position: "${a.position}"   # after / before / replace`);
        lines.push(`    # Nội dung theo từng ngôn ngữ — {{bot_text}} = câu trả lời AI, {{cta_url}} = biến đã đặt`);
        lines.push(`    content:`);
        for (const [lang, tpl] of Object.entries(a.templates ?? {})) {
          if (!(tpl as string).trim()) continue;
          lines.push(`      ${lang}: |`);
          for (const line of (tpl as string).split('\n')) {
            lines.push(`        ${line}`);
          }
        }

      } else if (a.type === 'append_cta') {
        lines.push(`  # ${num} Thêm nút bấm cho khách`);
        lines.push(`  - type: append_cta`);
        lines.push(`    buttons:`);
        for (const cta of a.ctas ?? []) {
          lines.push(`      - icon: "${cta.icon ?? ''}"`);
          lines.push(`        type: "${cta.type}"   # video / booking / phone / map / link`);
          lines.push(`        url: "${cta.url}"`);
          lines.push(`        label:   # Tên nút theo ngôn ngữ`);
          for (const [lang, lbl] of Object.entries(cta.label ?? {})) {
            if (lbl) lines.push(`          ${lang}: "${lbl}"`);
          }
        }

      } else if (a.type === 'set_variable') {
        lines.push(`  # ${num} Đặt biến — dùng {{tên_biến}} trong template bên dưới`);
        lines.push(`  - type: set_variable`);
        lines.push(`    variables:`);
        for (const [k, v] of Object.entries(a.variables ?? {})) {
          lines.push(`      ${k}: "${v}"`);
        }

      } else if (a.type === 'webhook_call') {
        lines.push(`  # ${num} Gọi API bên ngoài`);
        lines.push(`  - type: webhook_call`);
        if (a.webhookId) {
          lines.push(`    webhook_id: "${a.webhookId}"`);
        }
        if (a.url) {
          lines.push(`    url: "${a.url}"`);
        }
        lines.push(`    method: "${a.method ?? 'POST'}"`);
      }

      lines.push('');
    }

    return lines.join('\n');
  }

  // ─── YAML → Config converter ──────────────────────────────────────────────

  private _fromYamlItem(item: any): Partial<ScenarioConfig> {
    const triggers = (item.triggers ?? []).map((t: any) => {
      if (t.type === 'keyword') return {
        type:     'keyword',
        keywords: t.keywords ?? [],
        langs:    t.languages ?? t.langs ?? [],
        matchAll: t.match_all ?? false,
      };
      if (t.type === 'llm_intent') return {
        type:        'llm_intent',
        intentNames: t.intents ?? t.intentNames ?? [],
        minConfidence: t.min_confidence ?? t.minConfidence,
      };
      if (t.type === 'rag_category') return {
        type:       'rag_category',
        categories: t.categories ?? [],
      };
      if (t.type === 'always') return { type: 'always' };
      throw new Error(`Loại trigger không hợp lệ: "${t.type}"`);
    });

    const actions = (item.actions ?? []).map((a: any) => {
      if (a.type === 'rag_search') return {
        type:       'rag_search',
        categories: a.search_in ?? a.categories ?? [],
        topK:       a.max_results ?? a.topK ?? 4,
      };
      if (a.type === 'llm_generate') return {
        type:         'llm_generate',
        systemPrompt: a.prompt ?? a.systemPrompt ?? '',
        temperature:  a.creativity ?? a.temperature ?? 0.7,
        maxTokens:    a.max_tokens ?? a.maxTokens ?? 512,
      };
      if (a.type === 'inject_template') return {
        type:      'inject_template',
        position:  a.position ?? 'after_response',
        templates: a.content ?? a.templates ?? {},
      };
      if (a.type === 'append_cta') return {
        type: 'append_cta',
        ctas: (a.buttons ?? a.ctas ?? []).map((b: any) => ({
          type:  b.type,
          icon:  b.icon,
          url:   b.url,
          label: b.label ?? {},
        })),
      };
      if (a.type === 'set_variable') return {
        type:      'set_variable',
        variables: a.variables ?? {},
      };
      if (a.type === 'webhook_call') return {
        type:   'webhook_call',
        webhookId: a.webhook_id ?? a.webhookId,
        url:    a.url,
        method: a.method ?? 'POST',
      };
      throw new Error(`Loại action không hợp lệ: "${a.type}"`);
    });

    return {
      name:        item.name,
      description: item.description,
      priority:    item.priority ?? 100,
      isActive:    item.active  ?? item.isActive ?? true,
      triggerMode: item.trigger_mode ?? item.triggerMode ?? 'any',
      stopOnMatch: item.stop_after_this ?? item.stopOnMatch ?? false,
      langs:       item.languages ?? item.langs ?? [],
      timeRange:   item.time_range
        ? { start: item.time_range.from, end: item.time_range.to, timezone: item.time_range.timezone ?? 'Asia/Ho_Chi_Minh' }
        : null,
      triggers,
      actions,
    };
  }

  private _validate(item: any) {
    if (!item?.name)            throw new Error('Thiếu trường "name"');
    if (!item?.triggers?.length) throw new Error('Thiếu "triggers"');
    if (!item?.actions?.length)  throw new Error('Thiếu "actions"');
  }
}
