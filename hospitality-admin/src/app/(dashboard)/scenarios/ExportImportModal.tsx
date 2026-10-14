'use client';
import { useState, useRef, useCallback } from 'react';
import { scenarioExportApi } from '@/api/client';
import { Button, Spinner } from '@/components/ui';
import {
  X, Download, Upload, FileText, CheckCircle,
  AlertCircle, Copy, ExternalLink, ChevronDown, ChevronUp,
} from 'lucide-react';

interface Props {
  slug:      string;
  scenarios: { id: string; name: string }[];
  onImported: () => void;
  onClose:   () => void;
}

type Tab = 'export' | 'import';

export function ExportImportModal({ slug, scenarios, onImported, onClose }: Props) {
  const [tab,        setTab]        = useState<Tab>('export');
  const [exporting,  setExporting]  = useState(false);
  const [importing,  setImporting]  = useState(false);
  const [yamlText,   setYamlText]   = useState('');
  const [dragOver,   setDragOver]   = useState(false);
  const [result,     setResult]     = useState<{
    imported: number; skipped: number; errors: string[];
  } | null>(null);
  const [preview,    setPreview]    = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [copied,     setCopied]     = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Export ────────────────────────────────────────────────────────────────

  async function exportAll() {
    setExporting(true);
    try {
      const res  = await scenarioExportApi.exportAll(slug);
      const yaml = res.data as string;
      downloadYaml(yaml, `scenarios-${slug}.yaml`);
    } catch { alert('Lỗi export'); }
    finally { setExporting(false); }
  }

  async function exportOne(id: string, name: string) {
    try {
      const res  = await scenarioExportApi.exportOne(slug, id);
      downloadYaml(res.data as string, `scenario-${name.replace(/\s+/g,'-')}.yaml`);
    } catch { alert('Lỗi export'); }
  }

  async function previewExport() {
    setExporting(true);
    try {
      const res = await scenarioExportApi.exportAll(slug);
      setPreview(res.data as string);
      setShowPreview(true);
    } catch { alert('Lỗi preview'); }
    finally { setExporting(false); }
  }

  function downloadYaml(content: string, filename: string) {
    const blob = new Blob([content], { type: 'text/yaml;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  async function copyToClipboard() {
    if (!preview) await previewExport();
    await navigator.clipboard.writeText(preview);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // ── Import ────────────────────────────────────────────────────────────────

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) readFile(file);
  }, []);

  function readFile(file: File) {
    const reader = new FileReader();
    reader.onload = e => setYamlText(e.target?.result as string ?? '');
    reader.readAsText(file);
  }

  async function doImport() {
    if (!yamlText.trim()) { alert('Paste YAML hoặc chọn file'); return; }
    setImporting(true);
    setResult(null);
    try {
      const res = await scenarioExportApi.importText(slug, yamlText);
      setResult(res.data);
      if (res.data.imported > 0) onImported();
    } catch (e: any) {
      setResult({
        imported: 0, skipped: 0,
        errors: [e.response?.data?.message ?? e.message],
      });
    } finally { setImporting(false); }
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">

          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Export / Import kịch bản</h2>
              <p className="text-sm text-gray-500">File YAML — có thể mở bằng Notepad, VS Code...</p>
            </div>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 px-4 py-3 bg-gray-50 border-b border-gray-200 shrink-0">
            {(['export', 'import'] as Tab[]).map(t => (
              <button key={t} onClick={() => { setTab(t); setResult(null); setPreview(''); setShowPreview(false); }}
                className={`flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium transition-colors ${
                  tab === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}>
                {t === 'export' ? <Download className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
                {t === 'export' ? 'Export (tải xuống)' : 'Import (tải lên)'}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto">

            {/* ── EXPORT ── */}
            {tab === 'export' && (
              <div className="p-6 space-y-5">
                {/* How-to */}
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800">
                  <p className="font-medium mb-1">📋 Export để làm gì?</p>
                  <ul className="space-y-1 text-xs list-disc list-inside text-blue-700">
                    <li>Lưu backup kịch bản trước khi chỉnh sửa</li>
                    <li>Chia sẻ kịch bản với đồng nghiệp hoặc khách sạn khác</li>
                    <li>Chỉnh sửa bằng Notepad/Excel rồi import lại</li>
                    <li>File YAML có chú thích tiếng Việt đầy đủ — không cần biết code</li>
                  </ul>
                </div>

                {/* Export all */}
                <div className="border border-gray-200 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <p className="font-medium text-gray-900">Export tất cả ({scenarios.length} kịch bản)</p>
                      <p className="text-xs text-gray-500 mt-0.5">Tải toàn bộ kịch bản của khách sạn này</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={previewExport} loading={exporting}>
                        <FileText className="w-3.5 h-3.5" /> Xem trước
                      </Button>
                      <Button size="sm" onClick={exportAll} loading={exporting}>
                        <Download className="w-3.5 h-3.5" /> Tải xuống
                      </Button>
                    </div>
                  </div>

                  {/* Preview */}
                  {showPreview && preview && (
                    <div className="mt-3 border border-gray-200 rounded-lg overflow-hidden">
                      <div className="flex items-center justify-between px-3 py-2 bg-gray-800">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-gray-400 font-mono">scenarios-{slug}.yaml</span>
                          <span className="text-xs text-gray-600">({preview.length.toLocaleString()} ký tự)</span>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={copyToClipboard}
                            className="flex items-center gap-1 text-xs text-gray-400 hover:text-white transition-colors">
                            {copied ? <CheckCircle className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            {copied ? 'Đã copy' : 'Copy'}
                          </button>
                          <button onClick={() => setShowPreview(false)}
                            className="text-xs text-gray-500 hover:text-white">
                            Đóng ✕
                          </button>
                        </div>
                      </div>
                      <pre className="text-xs text-gray-300 bg-gray-900 p-4 overflow-auto max-h-64 font-mono leading-relaxed">
                        {preview.slice(0, 3000)}{preview.length > 3000 ? '\n\n... (còn nữa, tải xuống để xem đầy đủ)' : ''}
                      </pre>
                    </div>
                  )}
                </div>

                {/* Export individual */}
                {scenarios.length > 0 && (
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-100">
                      <p className="text-sm font-medium text-gray-700">Export từng kịch bản</p>
                    </div>
                    <div className="divide-y divide-gray-50 max-h-64 overflow-y-auto">
                      {scenarios.map(s => (
                        <div key={s.id} className="flex items-center justify-between px-4 py-2.5 hover:bg-gray-50">
                          <span className="text-sm text-gray-700">{s.name}</span>
                          <button onClick={() => exportOne(s.id, s.name)}
                            className="flex items-center gap-1.5 text-xs text-indigo-600 hover:text-indigo-800 font-medium">
                            <Download className="w-3.5 h-3.5" /> Tải xuống
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── IMPORT ── */}
            {tab === 'import' && (
              <div className="p-6 space-y-5">
                {/* How-to */}
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800">
                  <p className="font-medium mb-1">⚠️ Lưu ý khi import</p>
                  <ul className="space-y-1 text-xs list-disc list-inside text-amber-700">
                    <li>Kịch bản mới sẽ được <strong>thêm vào</strong>, không xóa kịch bản cũ</li>
                    <li>Nếu file có lỗi, hệ thống sẽ bỏ qua kịch bản đó và báo lỗi</li>
                    <li>Chỉ chấp nhận file <strong>.yaml</strong> hoặc <strong>.yml</strong></li>
                    <li>Có thể paste YAML trực tiếp vào ô bên dưới</li>
                  </ul>
                </div>

                {/* Drop zone */}
                <div
                  onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                    dragOver
                      ? 'border-indigo-400 bg-indigo-50'
                      : 'border-gray-300 hover:border-indigo-300 hover:bg-gray-50'
                  }`}>
                  <Upload className={`w-8 h-8 mx-auto mb-2 ${dragOver ? 'text-indigo-500' : 'text-gray-400'}`} />
                  <p className="text-sm font-medium text-gray-700">
                    {dragOver ? 'Thả file vào đây' : 'Kéo thả file YAML hoặc nhấn để chọn'}
                  </p>
                  <p className="text-xs text-gray-400 mt-1">Hỗ trợ: .yaml, .yml</p>
                  <input ref={fileRef} type="file" accept=".yaml,.yml" className="hidden"
                    onChange={e => e.target.files?.[0] && readFile(e.target.files[0])} />
                </div>

                {/* Divider */}
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-px bg-gray-200" />
                  <span className="text-xs text-gray-400">hoặc paste YAML trực tiếp</span>
                  <div className="flex-1 h-px bg-gray-200" />
                </div>

                {/* Paste area */}
                <div className="relative">
                  <textarea
                    value={yamlText}
                    onChange={e => { setYamlText(e.target.value); setResult(null); }}
                    rows={10}
                    placeholder={`# Paste nội dung YAML vào đây
# Ví dụ:
---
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
  - type: llm_generate`}
                    className="w-full rounded-xl border border-gray-300 px-4 py-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none bg-gray-50 text-gray-800 placeholder:text-gray-400"
                  />
                  {yamlText && (
                    <button onClick={() => { setYamlText(''); setResult(null); }}
                      className="absolute top-2 right-2 text-xs text-gray-400 hover:text-gray-600 bg-white border border-gray-200 rounded px-2 py-1">
                      Xóa ✕
                    </button>
                  )}
                </div>

                {/* Result */}
                {result && (
                  <div className={`rounded-xl p-4 border ${
                    result.errors.length === 0
                      ? 'bg-emerald-50 border-emerald-200'
                      : result.imported > 0
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-red-50 border-red-200'
                  }`}>
                    <div className="flex items-center gap-2 mb-2">
                      {result.imported > 0
                        ? <CheckCircle className="w-5 h-5 text-emerald-600" />
                        : <AlertCircle className="w-5 h-5 text-red-500" />}
                      <span className="font-medium text-sm text-gray-900">
                        {result.imported > 0
                          ? `Đã import ${result.imported} kịch bản thành công!`
                          : 'Import thất bại'}
                      </span>
                    </div>
                    {result.skipped > 0 && (
                      <p className="text-xs text-amber-700 mb-1">⚠️ Bỏ qua {result.skipped} kịch bản</p>
                    )}
                    {result.errors.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {result.errors.map((e, i) => (
                          <p key={i} className="text-xs text-red-600 bg-red-50 px-2 py-1 rounded font-mono">{e}</p>
                        ))}
                      </div>
                    )}
                    {result.imported > 0 && (
                      <p className="text-xs text-emerald-700 mt-1">
                        Tải lại trang để xem kịch bản mới.
                      </p>
                    )}
                  </div>
                )}

                {/* Import button */}
                <Button
                  onClick={doImport}
                  loading={importing}
                  disabled={!yamlText.trim()}
                  className="w-full">
                  <Upload className="w-4 h-4" />
                  Import kịch bản
                </Button>

                {/* Sample download */}
                <div className="text-center">
                  <p className="text-xs text-gray-400 mb-2">Chưa có file YAML? Tải mẫu:</p>
                  <button
                    onClick={() => {
                      const sample = SAMPLE_YAML;
                      const blob = new Blob([sample], { type: 'text/yaml' });
                      const url  = URL.createObjectURL(blob);
                      const a    = document.createElement('a');
                      a.href = url; a.download = 'kich-ban-mau.yaml'; a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-indigo-600 hover:text-indigo-800 font-medium underline underline-offset-2">
                    <Download className="w-3.5 h-3.5" />
                    Tải file YAML mẫu (có hướng dẫn chi tiết)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-gray-200 flex justify-end shrink-0">
            <Button variant="outline" onClick={onClose}>Đóng</Button>
          </div>
        </div>
      </div>
    </>
  );
}

// ─── File YAML mẫu cho người dùng download ────────────────────────────────────

const SAMPLE_YAML = `# ═══════════════════════════════════════════════════════════════
# FILE MẪU — Kịch bản trả lời Voice Bot
# ═══════════════════════════════════════════════════════════════
#
# Hướng dẫn:
#   1. Chỉnh sửa file này theo nhu cầu khách sạn của bạn
#   2. Lưu file (Ctrl+S)
#   3. Vào Admin Dashboard → Kịch bản → Import → chọn file này
#
# MỖI KỊCH BẢN BẮT ĐẦU BẰNG "---"
# ═══════════════════════════════════════════════════════════════

---
# ── KỊCH BẢN 1: Du lịch & Tour ─────────────────────────────────
name: "Du lịch & Tour"
description: "Giới thiệu dịch vụ tour và lồng ghép video"
priority: 10         # Số nhỏ hơn = chạy trước
active: true         # true = đang bật, false = tạm tắt

# Điều kiện kích hoạt
trigger_mode: "any"  # any = 1 điều kiện đúng là đủ
triggers:
  - type: keyword
    keywords:
      - "tour"
      - "du lịch"
      - "tham quan"
      - "travel"
      - "trip"

# Các bước xử lý (theo thứ tự)
actions:
  # Bước 1: Tìm thông tin tour trong cơ sở kiến thức
  - type: rag_search
    search_in: ["service", "faq"]

  # Bước 2: AI soạn câu trả lời
  - type: llm_generate
    prompt: |
      Bạn là tư vấn viên du lịch thân thiện của khách sạn.
      Hãy giới thiệu các tour hấp dẫn một cách nhiệt tình.
      Trả lời bằng ngôn ngữ: {{lang}}

  # Bước 3: Đặt link video và booking
  - type: set_variable
    variables:
      video_url: "https://www.youtube.com/@yourcompany"
      booking_url: "https://yourwebsite.com/tours"

  # Bước 4: Chèn link sau câu trả lời
  - type: inject_template
    position: "after_response"  # after / before / replace
    content:
      vi: |
        🎬 Xem video các điểm đến: {{video_url}}
        📋 Đặt tour ngay: {{booking_url}}
      en: |
        🎬 Watch destination highlights: {{video_url}}
        📋 Book a tour now: {{booking_url}}

  # Bước 5: Thêm nút bấm cho khách
  - type: append_cta
    buttons:
      - icon: "🎬"
        type: "video"     # video / booking / phone / map / link
        url: "https://www.youtube.com/@yourcompany"
        label:
          vi: "Xem video tour"
          en: "Watch Tour Video"
      - icon: "📋"
        type: "booking"
        url: "https://yourwebsite.com/tours"
        label:
          vi: "Đặt tour ngay"
          en: "Book a Tour"

---
# ── KỊCH BẢN 2: Khẩn cấp ────────────────────────────────────────
name: "Tình huống khẩn cấp"
description: "Phản hồi nhanh với số điện thoại khẩn cấp"
priority: 1          # Ưu tiên cao nhất
active: true
stop_after_this: true  # Dừng — không chạy kịch bản nào khác sau cái này

trigger_mode: "any"
triggers:
  - type: keyword
    keywords:
      - "cháy"
      - "cấp cứu"
      - "nguy hiểm"
      - "emergency"
      - "fire"
      - "help"

actions:
  - type: set_variable
    variables:
      hotel_phone: "028-3822-0000"

  - type: inject_template
    position: "replace_response"  # Thay hoàn toàn câu trả lời AI
    content:
      vi: |
        🚨 KHẨN CẤP — Vui lòng gọi ngay:
        • Cảnh sát / Cứu thương: 113 / 115
        • Lễ tân khách sạn 24/7: {{hotel_phone}}
      en: |
        🚨 EMERGENCY — Please call immediately:
        • Police / Ambulance: 113 / 115
        • Hotel front desk 24/7: {{hotel_phone}}

  - type: append_cta
    buttons:
      - icon: "🆘"
        type: "phone"
        url: "tel:113"
        label:
          vi: "Gọi 113"
          en: "Call 113"
      - icon: "📞"
        type: "phone"
        url: "tel:02838220000"
        label:
          vi: "Lễ tân 24/7"
          en: "Front Desk 24/7"
`;
