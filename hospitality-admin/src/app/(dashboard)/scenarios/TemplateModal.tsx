'use client';
import { useState, useEffect } from 'react';
import { scenarioApi } from '@/api/client';
import { Button, Spinner } from '@/components/ui';
import { X, Check, ChevronRight } from 'lucide-react';

interface Props {
  slug:     string;
  onSelect: (templateId: string) => void;
  onClose:  () => void;
}

const TEMPLATE_META: Record<string, { icon: string; color: string }> = {
  'tpl-emergency': { icon: '🚨', color: 'bg-red-50 border-red-200'    },
  'tpl-travel':    { icon: '✈️', color: 'bg-blue-50 border-blue-200'   },
  'tpl-spa':       { icon: '💆', color: 'bg-purple-50 border-purple-200' },
  'tpl-dining':    { icon: '🍽️', color: 'bg-amber-50 border-amber-200'  },
  'tpl-default':   { icon: '🔄', color: 'bg-gray-50 border-gray-200'   },
};

const ACTION_ICONS: Record<string, string> = {
  rag_search: '🔍', llm_generate: '🧠', inject_template: '📝',
  append_cta: '🔗', set_variable: '⚙️', webhook_call: '🌐',
};

export function TemplateModal({ slug, onSelect, onClose }: Props) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [selected,  setSelected]  = useState<string | null>(null);
  const [applying,  setApplying]  = useState(false);

  useEffect(() => {
    scenarioApi.getTemplates(slug)
      .then(r => setTemplates(r.data))
      .finally(() => setLoading(false));
  }, [slug]);

  async function apply() {
    if (!selected) return;
    setApplying(true);
    await onSelect(selected);
    setApplying(false);
  }

  const sel = templates.find(t => t.id === selected);

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Chọn template kịch bản</h2>
              <p className="text-sm text-gray-500">Tạo nhanh từ mẫu, tuỳ chỉnh sau</p>
            </div>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>

          {/* Content */}
          <div className="flex flex-1 overflow-hidden">
            {/* Template list */}
            <div className="w-64 border-r border-gray-200 overflow-y-auto p-3 space-y-2 shrink-0">
              {loading ? (
                <div className="flex justify-center py-8"><Spinner /></div>
              ) : templates.map(t => {
                const meta = TEMPLATE_META[t.id] ?? { icon: '📋', color: 'bg-gray-50 border-gray-200' };
                return (
                  <button key={t.id} onClick={() => setSelected(t.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all ${
                      selected === t.id
                        ? 'border-indigo-400 bg-indigo-50 ring-2 ring-indigo-200'
                        : `${meta.color} hover:border-gray-300`
                    }`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xl">{meta.icon}</span>
                      <span className="text-sm font-medium text-gray-900 flex-1">{t.name}</span>
                      {selected === t.id && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </div>
                    <p className="text-xs text-gray-500 leading-relaxed">{t.description}</p>
                    <div className="flex items-center gap-2 mt-2">
                      <span className="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">
                        P={t.priority}
                      </span>
                      <span className="text-xs text-gray-400">
                        {t.triggers?.length ?? 0} triggers
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Preview */}
            <div className="flex-1 overflow-y-auto p-6">
              {!sel ? (
                <div className="flex flex-col items-center justify-center h-full text-gray-400">
                  <ChevronRight className="w-8 h-8 mb-2 opacity-30" />
                  <p className="text-sm">Chọn template để xem chi tiết</p>
                </div>
              ) : (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900 mb-1">
                      {TEMPLATE_META[sel.id]?.icon} {sel.name}
                    </h3>
                    <p className="text-gray-500 text-sm">{sel.description}</p>
                  </div>

                  {/* Config summary */}
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: 'Ưu tiên',    value: sel.priority },
                      { label: 'Mode',        value: sel.triggerMode },
                      { label: 'Stop match',  value: sel.stopOnMatch ? 'Có' : 'Không' },
                    ].map(({ label, value }) => (
                      <div key={label} className="bg-gray-50 rounded-lg p-3 text-center">
                        <p className="text-xs text-gray-500 mb-1">{label}</p>
                        <p className="text-sm font-semibold text-gray-900">{String(value)}</p>
                      </div>
                    ))}
                  </div>

                  {/* Triggers */}
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                      Triggers ({sel.triggers?.length})
                    </p>
                    <div className="space-y-2">
                      {sel.triggers?.map((t: any, i: number) => (
                        <div key={i} className="flex items-start gap-2 bg-gray-50 rounded-lg p-3">
                          <span className="text-sm shrink-0">
                            {t.type === 'keyword' && '🔑'}
                            {t.type === 'llm_intent' && '🧠'}
                            {t.type === 'rag_category' && '📂'}
                            {t.type === 'always' && '⚡'}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-gray-700">{t.type}</p>
                            {t.keywords && (
                              <p className="text-xs text-gray-500 mt-0.5">
                                {t.keywords.join(', ')}
                              </p>
                            )}
                            {t.intentNames && (
                              <p className="text-xs text-gray-500 mt-0.5">{t.intentNames.join(', ')}</p>
                            )}
                            {t.categories && (
                              <p className="text-xs text-gray-500 mt-0.5">{t.categories.join(', ')}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Actions */}
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                      Actions ({sel.actions?.length})
                    </p>
                    <div className="space-y-2">
                      {sel.actions?.map((a: any, i: number) => (
                        <div key={i} className="flex items-start gap-3 bg-gray-50 rounded-lg p-3">
                          <span className="w-5 h-5 bg-indigo-100 rounded text-xs flex items-center justify-center font-mono text-indigo-600 shrink-0 mt-0.5">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-gray-700">
                              {ACTION_ICONS[a.type]} {a.type}
                            </p>
                            {a.type === 'rag_search' && a.categories?.length > 0 && (
                              <p className="text-xs text-gray-500">categories: {a.categories.join(', ')}</p>
                            )}
                            {a.type === 'inject_template' && (
                              <div className="mt-1 space-y-1">
                                <p className="text-xs text-gray-400">position: {a.position}</p>
                                {Object.entries(a.templates ?? {}).slice(0, 2).map(([lang, tpl]: any) => (
                                  <p key={lang} className="text-xs font-mono text-gray-500 bg-white rounded px-2 py-1 truncate">
                                    [{lang}] {tpl}
                                  </p>
                                ))}
                              </div>
                            )}
                            {a.type === 'append_cta' && a.ctas?.length > 0 && (
                              <div className="flex gap-1.5 mt-1 flex-wrap">
                                {a.ctas.map((c: any, ci: number) => (
                                  <span key={ci} className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">
                                    {c.icon} {c.label?.vi ?? c.label?.en}
                                  </span>
                                ))}
                              </div>
                            )}
                            {a.type === 'set_variable' && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {Object.entries(a.variables ?? {}).map(([k]: any) => (
                                  <code key={k} className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                                    {`{{${k}}}`}
                                  </code>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-gray-200 flex justify-end gap-3 shrink-0">
            <Button variant="outline" onClick={onClose}>Huỷ</Button>
            <Button onClick={apply} disabled={!selected} loading={applying}>
              Tạo từ template này
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
