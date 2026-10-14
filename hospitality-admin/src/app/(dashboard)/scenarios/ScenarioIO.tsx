'use client';
import { useState, useRef, useCallback } from 'react';
import { scenarioApi, scenarioIoApi } from '@/api/client';
import { Button, Spinner, Badge } from '@/components/ui';
import {
  X, Download, Upload, Copy, Check, FileText,
  AlertCircle, CheckCircle, ChevronDown, ChevronUp,
  BookOpen, Wand2,
} from 'lucide-react';

interface Props {
  slug:    string;
  onClose: () => void;
  onImported?: () => void;
}

type Tab = 'export' | 'import' | 'guide';

// ─── YAML guide content ───────────────────────────────────────────────────────

const YAML_EXAMPLE = `# Ví dụ kịch bản: Giới thiệu dịch vụ phòng gym
name: "Gym & Hồ bơi"
description: "Giới thiệu tiện ích thể thao của khách sạn"
priority: 25
active: true

# Kích hoạt khi khách hỏi về gym hoặc hồ bơi
trigger_mode: "any"
triggers:
  - type: keyword
    keywords:
      - "gym"
      - "hồ bơi"
      - "pool"
      - "tập thể dục"
      - "workout"

# Các bước xử lý
actions:
  # Bước 1: Tìm thông tin trong cơ sở dữ liệu
  - type: rag_search
    search_in: ["service"]

  # Bước 2: AI trả lời
  - type: llm_generate
    prompt: |
      Bạn là nhân viên khách sạn nhiệt tình.
      Giới thiệu hồ bơi và gym hấp dẫn.
      Trả lời bằng ngôn ngữ: {{lang}}

  # Bước 3: Đặt link bản đồ vị trí
  - type: set_variable
    variables:
      map_url: "https://maps.google.com/maps?q=hotel+gym"

  # Bước 4: Thêm thông tin vào cuối câu trả lời
  - type: inject_template
    position: "after"
    content:
      vi: |
        📍 Hồ bơi: tầng 5, mở cửa 6:00–22:00
        🏋️ Gym: tầng 6, mở cửa 24/7 (miễn phí)
        🗺️ Xem vị trí: {{map_url}}
      en: |
        📍 Pool: 5th floor, open 6:00 AM–10:00 PM
        🏋️ Gym: 6th floor, open 24/7 (complimentary)
        🗺️ View location: {{map_url}}

  # Bước 5: Thêm nút bấm
  - type: append_cta
    buttons:
      - icon: "🗺️"
        type: "map"
        url: "{{map_url}}"
        label:
          vi: "Xem vị trí"
          en: "View Location"`;

const GUIDE_SECTIONS = [
  {
    title: '📋 Cấu trúc cơ bản',
    content: `Mỗi kịch bản có 4 phần chính:
• name — tên kịch bản (bắt buộc)
• priority — thứ tự ưu tiên (1 = cao nhất)
• triggers — điều kiện kích hoạt
• actions — các bước xử lý`,
  },
  {
    title: '🔑 Loại triggers',
    content: `keyword — kích hoạt theo từ khoá
  keywords: ["tour", "du lịch", "travel"]

llm_intent — AI phân loại câu hỏi
  intents: ["tour_booking", "travel_inquiry"]

rag_category — match theo danh mục dữ liệu
  categories: ["menu", "policy", "faq"]

always — luôn kích hoạt (dùng cho kịch bản mặc định)`,
  },
  {
    title: '⚙️ Loại actions',
    content: `rag_search — tìm kiếm dữ liệu
  search_in: ["menu", "service"]

llm_generate — AI tạo câu trả lời
  prompt: "Bạn là nhân viên khách sạn..."

set_variable — đặt biến {{tên_biến}}
  variables:
    video_url: "https://youtube.com/..."

inject_template — chèn text vào câu trả lời
  position: "after"  # after / before / replace
  content:
    vi: "Xem thêm: {{video_url}}"
    en: "Watch more: {{video_url}}"

append_cta — thêm nút bấm
  buttons:
    - type: "video"    # video/booking/phone/map/link
      url: "https://..."
      label:
        vi: "Xem video"
        en: "Watch video"`,
  },
  {
    title: '💡 Biến có sẵn trong template',
    content: `{{lang}}       — ngôn ngữ người dùng (vi/en/zh...)
{{user_text}}  — câu hỏi của khách
{{bot_text}}   — câu trả lời của AI
{{hotel_id}}   — mã khách sạn

Biến tự đặt qua set_variable:
{{video_url}}, {{booking_url}}, v.v.`,
  },
  {
    title: '⚡ Mẹo nhanh',
    content: `• Export kịch bản mẫu → chỉnh sửa → Import lại
• Dùng "---" để phân cách nhiều kịch bản trong 1 file
• priority nhỏ hơn = chạy trước (Emergency nên là 1)
• stop_after_this: true → không chạy kịch bản khác sau đó
• active: false → tắt tạm thời mà không xóa`,
  },
];

// ─── Component ────────────────────────────────────────────────────────────────

export function ScenarioIO({ slug, onClose, onImported }: Props) {
  const [tab,        setTab]        = useState<Tab>('export');
  const [yamlText,   setYamlText]   = useState('');
  const [exporting,  setExporting]  = useState(false);
  const [importing,  setImporting]  = useState(false);
  const [copied,     setCopied]     = useState(false);
  const [dragOver,   setDragOver]   = useState(false);
  const [result,     setResult]     = useState<{ imported: number; skipped: number; errors: string[] } | null>(null);
  const [openGuide,  setOpenGuide]  = useState<number | null>(0);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Export ─────────────────────────────────────────────────────────────────

  async function exportAll() {
    setExporting(true);
    try {
      const res  = await scenarioIoApi.exportAll(slug);
      const text = res.data as string;
      setYamlText(text);
      setTab('export');

      // Auto download
      const blob = new Blob([text], { type: 'text/yaml;charset=utf-8' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `scenarios-${slug}-${new Date().toISOString().slice(0,10)}.yaml`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      alert('Lỗi export: ' + e.message);
    } finally { setExporting(false); }
  }

  async function copy() {
    await navigator.clipboard.writeText(yamlText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // ── Import ─────────────────────────────────────────────────────────────────

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) readFile(file);
  }, []);

  function readFile(file: File) {
    const reader = new FileReader();
    reader.onload = e => {
      setYamlText(e.target?.result as string ?? '');
      setTab('import');
      setResult(null);
    };
    reader.readAsText(file, 'utf-8');
  }

  async function importYaml() {
    if (!yamlText.trim()) return;
    setImporting(true);
    setResult(null);
    try {
      const res = await scenarioIoApi.importText(slug, yamlText);
      setResult(res.data);
      if (res.data.imported > 0) onImported?.();
    } catch (e: any) {
      setResult({
        imported: 0, skipped: 0,
        errors: [e.response?.data?.message ?? e.message],
      });
    } finally { setImporting(false); }
  }

  function loadExample() {
    setYamlText(YAML_EXAMPLE);
    setTab('import');
    setResult(null);
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col">

          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Export / Import kịch bản</h2>
              <p className="text-sm text-gray-500">File YAML — đọc được, chỉnh sửa được, không cần biết code</p>
            </div>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 px-4 py-2 border-b border-gray-100 bg-gray-50 shrink-0">
            {[
              { id: 'export' as Tab, icon: Download,  label: 'Export' },
              { id: 'import' as Tab, icon: Upload,    label: 'Import' },
              { id: 'guide'  as Tab, icon: BookOpen,  label: 'Hướng dẫn' },
            ].map(({ id, icon: Icon, label }) => (
              <button key={id} onClick={() => setTab(id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                  tab === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}>
                <Icon className="w-4 h-4" />{label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-hidden flex">

            {/* ── EXPORT TAB ── */}
            {tab === 'export' && (
              <div className="flex-1 flex flex-col p-6 gap-4 overflow-hidden">
                <div className="flex items-center gap-3">
                  <Button onClick={exportAll} loading={exporting}>
                    <Download className="w-4 h-4" /> Tải file YAML
                  </Button>
                  <span className="text-sm text-gray-500">hoặc xem nội dung bên dưới để sao chép</span>
                </div>

                {yamlText ? (
                  <div className="flex-1 relative overflow-hidden">
                    <div className="absolute top-2 right-2 z-10">
                      <button onClick={copy}
                        className="flex items-center gap-1.5 text-xs bg-gray-800 text-gray-300 hover:text-white px-3 py-1.5 rounded-lg transition-colors">
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? 'Đã sao chép' : 'Sao chép'}
                      </button>
                    </div>
                    <textarea
                      readOnly value={yamlText}
                      className="w-full h-full font-mono text-xs bg-gray-900 text-gray-100 rounded-xl p-4 resize-none focus:outline-none leading-relaxed"
                    />
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-xl text-gray-400">
                    <FileText className="w-12 h-12 mb-3 opacity-30" />
                    <p className="text-sm font-medium">Nhấn "Tải file YAML" để export</p>
                    <p className="text-xs mt-1">File sẽ được tải xuống và hiển thị ở đây</p>
                  </div>
                )}
              </div>
            )}

            {/* ── IMPORT TAB ── */}
            {tab === 'import' && (
              <div className="flex-1 flex flex-col p-6 gap-4 overflow-hidden">
                {/* Drop zone + buttons */}
                <div className="flex items-center gap-3 shrink-0">
                  <div
                    onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                    onClick={() => fileRef.current?.click()}
                    className={`flex-1 flex items-center justify-center gap-3 h-14 rounded-xl border-2 border-dashed cursor-pointer transition-colors ${
                      dragOver
                        ? 'border-indigo-400 bg-indigo-50 text-indigo-600'
                        : 'border-gray-300 hover:border-indigo-300 hover:bg-gray-50 text-gray-500'
                    }`}>
                    <Upload className="w-5 h-5" />
                    <span className="text-sm">Kéo thả file .yaml hoặc nhấn để chọn</span>
                    <input ref={fileRef} type="file" accept=".yaml,.yml,.txt" className="hidden"
                      onChange={e => { const f = e.target.files?.[0]; if (f) readFile(f); }} />
                  </div>
                  <span className="text-gray-400 text-sm">hoặc</span>
                  <Button variant="outline" onClick={loadExample}>
                    <Wand2 className="w-4 h-4" /> Xem ví dụ
                  </Button>
                </div>

                {/* YAML editor */}
                <div className="flex-1 relative overflow-hidden">
                  <p className="text-xs text-gray-400 mb-1.5">
                    Dán nội dung YAML vào đây hoặc kéo thả file ở trên:
                  </p>
                  <textarea
                    value={yamlText}
                    onChange={e => { setYamlText(e.target.value); setResult(null); }}
                    placeholder={`# Dán nội dung YAML vào đây...\n# Hoặc nhấn "Xem ví dụ" để xem mẫu\n\nname: "Tên kịch bản"\npriority: 100\n...`}
                    className="w-full h-full font-mono text-xs bg-gray-900 text-gray-100 placeholder:text-gray-600 rounded-xl p-4 resize-none focus:outline-none leading-relaxed"
                  />
                </div>

                {/* Result */}
                {result && (
                  <div className={`shrink-0 rounded-xl p-4 border ${
                    result.errors.length > 0
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}>
                    <div className="flex items-start gap-3">
                      {result.imported > 0
                        ? <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        : <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      }
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                          {result.imported > 0 && (
                            <Badge variant="success">✓ {result.imported} kịch bản đã import</Badge>
                          )}
                          {result.skipped > 0 && (
                            <Badge variant="warning">⚠ {result.skipped} bỏ qua</Badge>
                          )}
                        </div>
                        {result.errors.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {result.errors.map((e, i) => (
                              <p key={i} className="text-xs text-red-700 font-mono bg-red-50 px-2 py-1 rounded">
                                ✗ {e}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Import button */}
                <div className="flex justify-end shrink-0">
                  <Button
                    onClick={importYaml}
                    disabled={!yamlText.trim()}
                    loading={importing}>
                    <Upload className="w-4 h-4" /> Import kịch bản
                  </Button>
                </div>
              </div>
            )}

            {/* ── GUIDE TAB ── */}
            {tab === 'guide' && (
              <div className="flex-1 overflow-y-auto p-6 space-y-3">
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 text-sm text-indigo-800 mb-4">
                  <p className="font-medium mb-1">💡 File YAML là gì?</p>
                  <p className="text-xs leading-relaxed">
                    YAML là định dạng văn bản đơn giản — bạn có thể mở bằng Notepad, Google Docs, hay bất kỳ editor nào.
                    Chỉnh sửa trực tiếp rồi Import lại vào hệ thống. Không cần biết lập trình.
                  </p>
                </div>

                {GUIDE_SECTIONS.map((section, i) => (
                  <div key={i} className="border border-gray-200 rounded-xl overflow-hidden">
                    <button
                      onClick={() => setOpenGuide(openGuide === i ? null : i)}
                      className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50 transition-colors">
                      <span className="text-sm font-medium text-gray-900">{section.title}</span>
                      {openGuide === i
                        ? <ChevronUp className="w-4 h-4 text-gray-400" />
                        : <ChevronDown className="w-4 h-4 text-gray-400" />}
                    </button>
                    {openGuide === i && (
                      <div className="px-4 pb-4 border-t border-gray-100">
                        <pre className="text-xs text-gray-700 font-mono whitespace-pre-wrap leading-relaxed mt-3 bg-gray-50 rounded-lg p-3">
                          {section.content}
                        </pre>
                      </div>
                    )}
                  </div>
                ))}

                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <button
                    onClick={() => setOpenGuide(openGuide === 99 ? null : 99)}
                    className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50">
                    <span className="text-sm font-medium text-gray-900">📄 Xem file YAML mẫu đầy đủ</span>
                    {openGuide === 99
                      ? <ChevronUp className="w-4 h-4 text-gray-400" />
                      : <ChevronDown className="w-4 h-4 text-gray-400" />}
                  </button>
                  {openGuide === 99 && (
                    <div className="border-t border-gray-100">
                      <div className="flex justify-end px-4 pt-3">
                        <Button variant="outline" size="sm"
                          onClick={() => { setYamlText(YAML_EXAMPLE); setTab('import'); }}>
                          <Wand2 className="w-3.5 h-3.5" /> Dùng ví dụ này
                        </Button>
                      </div>
                      <pre className="text-xs font-mono text-gray-700 p-4 overflow-x-auto leading-relaxed bg-gray-50 m-4 mt-2 rounded-lg">
                        {YAML_EXAMPLE}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
