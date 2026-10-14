'use client';
import { useState, useEffect } from 'react';
import { hotelApi, scenarioApi } from '@/api/client';
import type { Hotel, Scenario, ScenarioVersion } from '@/types';
import {
  Card, CardContent, Button, Select, Badge, Empty, Spinner, Toast,
} from '@/components/ui';
import {
  Plus, ChevronUp, ChevronDown, ToggleLeft, ToggleRight, FileUp, FileDown,
  Pencil, Trash2, Layers, Zap, Copy, FlaskConical, History,
} from 'lucide-react';
import { ScenarioDrawer } from './ScenarioDrawer';
import { TemplateModal } from './TemplateModal';
import { ScenarioTester } from './ScenarioTester';
import { ExportImportModal } from './ExportImportModal';
import { ScenarioIO } from './ScenarioIO';

const ACTION_ICONS: Record<string, string> = {
  rag_search: '🔍', llm_generate: '🧠', inject_template: '📝',
  append_cta: '🔗', set_variable: '⚙️', webhook_call: '🌐',
};

export default function ScenariosPage() {
  const [hotels,    setHotels]    = useState<Hotel[]>([]);
  const [slug,      setSlug]      = useState('');
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [loading,   setLoading]   = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawer,    setDrawer]    = useState<{ open: boolean; scenario?: Scenario }>({ open: false });
  const [showTpl,   setShowTpl]   = useState(false);
  const [showTest,  setShowTest]  = useState(false);
  const [showEI,    setShowEI]    = useState(false);
  const [showIO,    setShowIO]    = useState(false);
  const [cloneDialog, setCloneDialog] = useState<{ open: boolean; scenarioIds: string[] }>({ open: false, scenarioIds: [] });
  const [versionDialog, setVersionDialog] = useState<{ open: boolean; scenario?: Scenario; versions: ScenarioVersion[]; loading: boolean }>({ open: false, versions: [], loading: false });
  const [cloneTargetSlug, setCloneTargetSlug] = useState('');
  const [cloning, setCloning] = useState(false);
  const [toast,     setToast]     = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    hotelApi.list().then(r => {
      setHotels(r.data);
      if (r.data.length > 0) setSlug(r.data[0].slug);
    });
  }, []);

  useEffect(() => {
    setSelectedIds([]);
    if (slug) load();
  }, [slug]);

  async function load() {
    setLoading(true);
    try { const res = await scenarioApi.list(slug); setScenarios(res.data); }
    catch { setToast({ msg: 'Không tải được kịch bản', type: 'error' }); }
    finally { setLoading(false); }
  }

  async function toggle(id: string) {
    try {
      await scenarioApi.toggle(slug, id);
      setScenarios(prev => prev.map(s => s.id === id ? { ...s, isActive: !s.isActive } : s));
    } catch { setToast({ msg: 'Lỗi thay đổi trạng thái', type: 'error' }); }
  }

  async function remove(s: Scenario) {
    if (!confirm(`Xóa kịch bản "${s.name}"?`)) return;
    try {
      await scenarioApi.delete(slug, s.id);
      setScenarios(prev => prev.filter(x => x.id !== s.id));
      setToast({ msg: 'Đã xóa kịch bản', type: 'success' });
    } catch { setToast({ msg: 'Lỗi xóa', type: 'error' }); }
  }

  async function movePriority(id: string, direction: 'up' | 'down') {
    const idx = scenarios.findIndex(s => s.id === id);
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === scenarios.length - 1) return;
    const newList  = [...scenarios];
    const swapIdx  = direction === 'up' ? idx - 1 : idx + 1;
    [newList[idx], newList[swapIdx]] = [newList[swapIdx], newList[idx]];
    const reordered = newList.map((s, i) => ({ ...s, priority: (i + 1) * 10 }));
    setScenarios(reordered);
    try { await scenarioApi.reorder(slug, reordered.map(s => ({ id: s.id, priority: s.priority }))); }
    catch { load(); }
  }

  function openCloneDialog(ids: string[]) {
    const fallbackTarget = hotels.find(h => h.slug !== slug)?.slug ?? slug;
    setCloneTargetSlug(fallbackTarget);
    setCloneDialog({ open: true, scenarioIds: ids });
  }

  async function submitClone() {
    if (!cloneDialog.scenarioIds.length || !cloneTargetSlug) return;
    setCloning(true);
    try {
      if (cloneDialog.scenarioIds.length === 1) {
        await scenarioApi.cloneOne(slug, cloneDialog.scenarioIds[0], cloneTargetSlug);
      } else {
        await scenarioApi.cloneMany(slug, cloneDialog.scenarioIds, cloneTargetSlug);
      }
      setToast({ msg: 'Đã sao chép kịch bản sang khách sạn khác', type: 'success' });
      setCloneDialog({ open: false, scenarioIds: [] });
      setSelectedIds([]);
      load();
    } catch {
      setToast({ msg: 'Lỗi sao chép kịch bản', type: 'error' });
    } finally {
      setCloning(false);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function toggleSelectAll() {
    setSelectedIds(prev => prev.length === scenarios.length ? [] : scenarios.map(s => s.id));
  }

  async function openVersions(scenario: Scenario) {
    setVersionDialog({ open: true, scenario, versions: [], loading: true });
    try {
      const res = await scenarioApi.versions(slug, scenario.id);
      setVersionDialog({ open: true, scenario, versions: res.data, loading: false });
    } catch {
      setVersionDialog({ open: true, scenario, versions: [], loading: false });
      setToast({ msg: 'Không tải được lịch sử kịch bản', type: 'error' });
    }
  }

  async function rollbackVersion(version: ScenarioVersion) {
    if (!versionDialog.scenario) return;
    if (!confirm(`Rollback "${versionDialog.scenario.name}" về version #${version.versionNo}?`)) return;
    try {
      await scenarioApi.rollback(slug, versionDialog.scenario.id, version.id);
      setToast({ msg: 'Đã rollback kịch bản', type: 'success' });
      setVersionDialog({ open: false, versions: [], loading: false });
      load();
    } catch {
      setToast({ msg: 'Rollback thất bại', type: 'error' });
    }
  }

  async function onTemplateSelected(templateId: string) {
    try {
      await scenarioApi.createFromTemplate(slug, templateId);
      setShowTpl(false);
      setToast({ msg: 'Đã tạo kịch bản từ template', type: 'success' });
      load();
    } catch { setToast({ msg: 'Lỗi tạo từ template', type: 'error' }); }
  }

  return (
    <div className={`flex h-screen overflow-hidden ${showTest ? '' : 'flex-col'}`}>

      {/* Left panel — scenario list */}
      <div className={`flex flex-col overflow-hidden ${showTest ? 'w-[55%] border-r border-gray-200' : 'flex-1'}`}>
        {/* Header */}
        <div className="flex items-center justify-between px-8 py-5 border-b border-gray-200 bg-white shrink-0">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Kịch bản trả lời</h1>
            <p className="text-gray-500 text-sm mt-0.5">
              {scenarios.filter(s => s.isActive).length}/{scenarios.length} đang bật
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={slug} onChange={e => setSlug(e.target.value)} className="w-48">
              {hotels.map(h => <option key={h.slug} value={h.slug}>{h.name}</option>)}
            </Select>
            <Button variant={showTest ? 'default' : 'outline'}
              onClick={() => setShowTest(t => !t)}
              className={showTest ? 'bg-emerald-600 hover:bg-emerald-700' : ''}>
              <FlaskConical className="w-4 h-4" />
              {showTest ? 'Đang test' : 'Test kịch bản'}
            </Button>
            <Button variant="outline" onClick={() => setShowIO(true)}>
              <FileDown className="w-4 h-4" /> Export/Import
            </Button>
            <Button variant="outline" onClick={() => setShowEI(true)}>
              <FileUp className="w-4 h-4" /> Export / Import
            </Button>
            <Button variant="outline" onClick={() => setShowTpl(true)}>
              <Layers className="w-4 h-4" /> Template
            </Button>
            <Button onClick={() => setDrawer({ open: true })}>
              <Plus className="w-4 h-4" /> Tạo mới
            </Button>
          </div>
        </div>

        <div className="px-8 py-3 border-b border-gray-200 bg-white flex items-center justify-between gap-3 shrink-0">
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={scenarios.length > 0 && selectedIds.length === scenarios.length}
              onChange={toggleSelectAll}
            />
            Chọn tất cả
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">
              {selectedIds.length > 0 ? `${selectedIds.length} kịch bản đã chọn` : 'Chọn kịch bản để sao chép sang khách sạn khác'}
            </span>
            <Button
              variant="outline"
              disabled={selectedIds.length === 0}
              onClick={() => openCloneDialog(selectedIds)}
            >
              <Copy className="w-4 h-4" />
              Áp dụng sang khách sạn khác
            </Button>
          </div>
        </div>

        {/* Hint bar */}
        <div className="px-8 py-2 bg-indigo-50 border-b border-indigo-100 flex gap-6 text-xs text-indigo-700 shrink-0">
          <span className="flex items-center gap-1"><Zap className="w-3 h-3" /> Số nhỏ = ưu tiên cao</span>
          <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> Nhiều kịch bản có thể match cùng lúc</span>
          <span className="flex items-center gap-1"><FlaskConical className="w-3 h-3" /> Nhấn "Test kịch bản" để thử ngay</span>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto px-8 py-5">
          {loading ? (
            <div className="flex justify-center py-20"><Spinner /></div>
          ) : scenarios.length === 0 ? (
            <Card><CardContent><Empty message="Chưa có kịch bản — nhấn 'Template' để tạo nhanh" /></CardContent></Card>
          ) : (
            <div className="space-y-2.5">
              {scenarios.map((s, idx) => (
                <Card key={s.id} className={`transition-all ${!s.isActive ? 'opacity-55' : ''}`}>
                  <CardContent className="py-3">
                    <div className="flex items-start gap-3">
                      <label className="mt-2 shrink-0">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onChange={() => toggleSelected(s.id)}
                        />
                      </label>

                      {/* Priority arrows */}
                      <div className="flex flex-col items-center gap-0.5 shrink-0 mt-0.5">
                        <button onClick={() => movePriority(s.id, 'up')} disabled={idx === 0}
                          className="p-0.5 rounded text-gray-300 hover:text-gray-600 disabled:opacity-20">
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <span className="text-xs font-mono font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded min-w-[32px] text-center">
                          {s.priority}
                        </span>
                        <button onClick={() => movePriority(s.id, 'down')} disabled={idx === scenarios.length - 1}
                          className="p-0.5 rounded text-gray-300 hover:text-gray-600 disabled:opacity-20">
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1.5">
                          <span className="font-semibold text-gray-900 text-sm">{s.name}</span>
                          <Badge variant={s.isActive ? 'success' : 'gray'} className="text-xs">
                            {s.isActive ? 'Bật' : 'Tắt'}
                          </Badge>
                          {s.stopOnMatch && <Badge variant="danger" className="text-xs">stop</Badge>}
                          {s.timeRange && (
                            <Badge variant="warning" className="text-xs">
                              ⏰ {s.timeRange.start}–{s.timeRange.end}
                            </Badge>
                          )}
                          {(s.langs?.length ?? 0) > 0 && (
                            <Badge variant="info" className="text-xs">{s.langs?.join(', ')}</Badge>
                          )}
                          {s.matchCount > 0 && (
                            <span className="text-xs text-gray-400">{s.matchCount.toLocaleString('vi-VN')} match</span>
                          )}
                        </div>

                        {/* Triggers compact */}
                        <div className="flex flex-wrap gap-1 mb-1">
                          {s.triggers.map((t, i) => (
                            <span key={i} className={`text-xs px-1.5 py-0.5 rounded-full ${
                              t.type === 'keyword'      ? 'bg-blue-100 text-blue-700' :
                              t.type === 'llm_intent'   ? 'bg-amber-100 text-amber-700' :
                              t.type === 'rag_category' ? 'bg-emerald-100 text-emerald-700' :
                                                          'bg-gray-100 text-gray-600'
                            }`}>
                              {t.type === 'keyword'      && `🔑 ${(t.keywords ?? []).slice(0,2).join(', ')}${(t.keywords?.length ?? 0) > 2 ? '…' : ''}`}
                              {t.type === 'llm_intent'   && `🧠 ${(t.intentNames ?? []).slice(0,2).join(', ')}`}
                              {t.type === 'rag_category' && `📂 ${(t.categories ?? []).join(', ')}`}
                              {t.type === 'always'       && '⚡ always'}
                            </span>
                          ))}
                        </div>

                        {/* Actions compact */}
                        <div className="flex flex-wrap gap-1">
                          {s.actions.map((a, i) => (
                            <span key={i} className="text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded font-mono">
                              {ACTION_ICONS[a.type]}{a.type === 'inject_template' ? ` [${(a as any).position?.replace('_response','')}]` : ''}
                              {a.type === 'append_cta' && (a as any).ctas?.length ? ` ×${(a as any).ctas.length}` : ''}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button onClick={() => toggle(s.id)} title={s.isActive ? 'Tắt' : 'Bật'}
                          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
                          {s.isActive
                            ? <ToggleRight className="w-5 h-5 text-emerald-500" />
                            : <ToggleLeft  className="w-5 h-5 text-gray-400" />}
                        </button>
                        <button onClick={() => openCloneDialog([s.id])} title="Sao chép sang khách sạn khác"
                          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
                          <Copy className="w-3.5 h-3.5 text-gray-500" />
                        </button>
                        <button onClick={() => openVersions(s)} title="Versions / rollback"
                          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
                          <History className="w-3.5 h-3.5 text-gray-500" />
                        </button>
                        <button onClick={() => setDrawer({ open: true, scenario: s })} title="Sửa"
                          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
                          <Pencil className="w-3.5 h-3.5 text-gray-500" />
                        </button>
                        <button onClick={() => remove(s)} title="Xóa"
                          className="p-1.5 rounded-lg hover:bg-red-50 transition-colors">
                          <Trash2 className="w-3.5 h-3.5 text-red-400" />
                        </button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right panel — tester */}
      {showTest && (
        <div className="flex-1 flex flex-col overflow-hidden bg-white">
          <div className="px-4 py-3 border-b border-gray-200 shrink-0 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-emerald-600" />
              <span className="font-semibold text-sm text-gray-900">Test kịch bản</span>
              <span className="text-xs text-gray-400">— gọi trực tiếp BE API</span>
            </div>
            <button onClick={() => setShowTest(false)}
              className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1 rounded hover:bg-gray-100">
              Đóng ✕
            </button>
          </div>
          <div className="flex-1 overflow-hidden">
            <ScenarioTester slug={slug} />
          </div>
        </div>
      )}

      {/* Overlays */}
      {drawer.open && (
        <ScenarioDrawer
          slug={slug}
          scenario={drawer.scenario}
          onSaved={() => { setDrawer({ open: false }); load(); setToast({ msg: 'Đã lưu kịch bản', type: 'success' }); }}
          onClose={() => setDrawer({ open: false })}
        />
      )}
      {showEI && (
        <ExportImportModal
          slug={slug}
          scenarios={scenarios}
          onImported={() => { setShowEI(false); load(); }}
          onClose={() => setShowEI(false)}
        />
      )}
      {showTpl && (
        <TemplateModal
          slug={slug}
          onSelect={onTemplateSelected}
          onClose={() => setShowTpl(false)}
        />
      )}
      {cloneDialog.open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-gray-200">
            <div className="px-6 py-5 border-b border-gray-200">
              <h2 className="text-lg font-semibold text-gray-900">Sao chép kịch bản sang khách sạn khác</h2>
              <p className="text-sm text-gray-500 mt-1">
                {cloneDialog.scenarioIds.length === 1
                  ? 'Chọn khách sạn đích cho kịch bản này.'
                  : `Chọn khách sạn đích cho ${cloneDialog.scenarioIds.length} kịch bản đã chọn.`}
              </p>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Khách sạn đích</label>
                <Select value={cloneTargetSlug} onChange={e => setCloneTargetSlug(e.target.value)} className="w-full">
                  {hotels.map(h => (
                    <option key={h.slug} value={h.slug}>
                      {h.name} ({h.slug}){h.slug === slug ? ' — khách sạn hiện tại' : ''}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="rounded-xl bg-gray-50 border border-gray-200 p-4">
                <div className="text-sm font-medium text-gray-700 mb-2">Sẽ sao chép</div>
                <ul className="space-y-1 text-sm text-gray-600">
                  {cloneDialog.scenarioIds.slice(0, 5).map(id => {
                    const scenario = scenarios.find(s => s.id === id);
                    return <li key={id}>• {scenario?.name ?? id}</li>;
                  })}
                  {cloneDialog.scenarioIds.length > 5 && (
                    <li>• Và {cloneDialog.scenarioIds.length - 5} kịch bản khác</li>
                  )}
                </ul>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-gray-200 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCloneDialog({ open: false, scenarioIds: [] })}>
                Hủy
              </Button>
              <Button onClick={submitClone} disabled={cloning || !cloneTargetSlug}>
                {cloning ? 'Đang sao chép...' : 'Xác nhận sao chép'}
              </Button>
            </div>
          </div>
        </div>
      )}
      {versionDialog.open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-gray-200">
            <div className="px-6 py-5 border-b border-gray-200 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Versions / rollback</h2>
                <p className="text-sm text-gray-500 mt-1">{versionDialog.scenario?.name}</p>
              </div>
              <button onClick={() => setVersionDialog({ open: false, versions: [], loading: false })}
                className="text-gray-400 hover:text-gray-600">✕</button>
            </div>
            <div className="p-6 max-h-[70vh] overflow-y-auto">
              {versionDialog.loading ? (
                <div className="flex justify-center py-10"><Spinner /></div>
              ) : versionDialog.versions.length === 0 ? (
                <Empty message="Chưa có version nào cho kịch bản này" />
              ) : (
                <div className="space-y-3">
                  {versionDialog.versions.map(version => (
                    <div key={version.id} className="rounded-xl border border-gray-200 p-4 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="info">#{version.versionNo}</Badge>
                          <Badge variant="gray">{version.source}</Badge>
                          <span className="text-sm text-gray-500">
                            {new Date(version.createdAt).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-gray-900 mt-2">{version.snapshot?.name}</p>
                        <p className="text-xs text-gray-500 mt-1">
                          {(version.snapshot?.triggers ?? []).length} triggers · {(version.snapshot?.actions ?? []).length} actions
                        </p>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => rollbackVersion(version)}>
                        Rollback
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
