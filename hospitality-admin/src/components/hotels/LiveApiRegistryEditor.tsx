'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Input, Label, Badge } from '@/components/ui';
import { Plus, Trash2, GripVertical, ArrowUp, ArrowDown, ChevronUp, ChevronDown } from 'lucide-react';
import type { Hotel, LiveApiRule, LocalizedText } from '@/types';

const DEFAULT_CONTEXT_HINTS = ['hotel_name', 'hotel_id', 'timezone', 'lat', 'lng', 'city'];
const MESSAGE_LANGS = ['vi', 'en'] as const;

function toLocalizedMap(value: LocalizedText | undefined): Record<string, string> {
  if (!value) return {};
  if (typeof value === 'string') {
    return MESSAGE_LANGS.reduce<Record<string, string>>((acc, lang) => {
      acc[lang] = value;
      return acc;
    }, {});
  }
  return { ...value };
}

function NoDataMessageEditor({
  value,
  onChange,
}: {
  value?: LocalizedText;
  onChange: (value: Record<string, string>) => void;
}) {
  const current = toLocalizedMap(value);
  const update = (lang: string, next: string) => onChange({ ...current, [lang]: next });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
      {MESSAGE_LANGS.map(lang => (
        <Input
          key={lang}
          value={current[lang] ?? ''}
          onChange={e => update(lang, e.target.value)}
          placeholder={`Thông báo không có dữ liệu (${lang.toUpperCase()})`}
        />
      ))}
    </div>
  );
}

type LiveApiRegistryEditorProps = {
  rules: LiveApiRule[];
  hotelName?: string;
  hotelId?: string;
  hotels?: Hotel[];
  applyingRuleId?: string | null;
  onChange: (rules: LiveApiRule[]) => void;
  onApplyRule?: (rule: LiveApiRule) => void;
};

export function LiveApiRegistryEditor({
  rules,
  hotelName,
  hotelId,
  hotels = [],
  applyingRuleId,
  onChange,
  onApplyRule,
}: LiveApiRegistryEditorProps) {
  const [collapsedRuleIds, setCollapsedRuleIds] = useState<string[]>([]);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!initializedRef.current && rules.length > 0) {
      setCollapsedRuleIds(rules.map(rule => rule.id));
      initializedRef.current = true;
      return;
    }
    setCollapsedRuleIds(prev => prev.filter(id => rules.some(rule => rule.id === id)));
  }, [rules]);

  function updateRule(index: number, patch: Partial<LiveApiRule>) {
    onChange(rules.map((rule, ruleIndex) => (ruleIndex === index ? { ...rule, ...patch } : rule)));
  }

  function updateFallback(index: number, fallbackText: string) {
    const fallbackTo = fallbackText
      .split(',')
      .map(value => value.trim())
      .filter(Boolean);
    updateRule(index, { fallbackTo });
  }

  function moveRule(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= rules.length) return;
    const nextRules = [...rules];
    [nextRules[index], nextRules[nextIndex]] = [nextRules[nextIndex], nextRules[index]];
    onChange(nextRules);
  }

  function addRule() {
    const ruleKey = `live-${Date.now()}`;
    onChange([
      ...rules,
        {
          id: ruleKey,
          name: 'Live API mới',
          kind: 'weather',
        enabled: true,
        priority: rules.length + 1,
        source: 'live_api',
        provider: '',
        config: {
          ruleKey,
          triggerKeywords: [],
          contextKeys: [...DEFAULT_CONTEXT_HINTS],
        },
        fallbackTo: [],
        defaultValue: '',
        noDataMessage: { vi: 'Không đủ dữ liệu', en: 'Not enough data' },
      },
    ]);
  }

  function removeRule(index: number) {
    onChange(rules.filter((_, ruleIndex) => ruleIndex !== index));
  }

  function toggleTargetHotel(index: number, slug: string) {
    const rule = rules[index];
    const current = rule.targetHotelIds ?? (hotelId ? [hotelId] : []);
    updateRule(index, {
      applyAllHotels: false,
      targetHotelIds: current.includes(slug)
        ? current.filter(value => value !== slug)
        : [...current, slug],
    });
  }

  function toggleCollapsed(ruleId: string) {
    setCollapsedRuleIds(prev => prev.includes(ruleId)
      ? prev.filter(id => id !== ruleId)
      : [...prev, ruleId]);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Live APIs</h3>
            <p className="text-sm text-gray-500">
              Cấu hình thứ tự ưu tiên, bật/tắt và fallback cho từng dữ liệu realtime.
            </p>
          </div>
          <Button type="button" onClick={addRule}>
            <Plus className="w-4 h-4" /> Thêm live API
          </Button>
        </div>
      </div>

      {hotelName || hotelId ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          Áp dụng cho: <span className="font-medium">{hotelName ?? hotelId}</span>
          {hotelName && hotelId ? <span className="text-indigo-700"> · {hotelId}</span> : null}
        </div>
      ) : null}

      <div className="space-y-4">
        {rules.map((rule, index) => (
          <div key={rule.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex flex-col gap-1 pt-1 text-gray-400">
                <button type="button" onClick={() => moveRule(index, -1)} className="hover:text-gray-700">
                  <ArrowUp className="w-4 h-4" />
                </button>
                <GripVertical className="w-4 h-4" />
                <button type="button" onClick={() => moveRule(index, 1)} className="hover:text-gray-700">
                  <ArrowDown className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-semibold text-gray-900 truncate">{rule.name}</h4>
                      <Badge variant={rule.enabled ? 'success' : 'gray'} className="text-xs">
                        {rule.enabled ? 'Bật' : 'Tắt'}
                      </Badge>
                      <Badge variant="gray" className="text-xs">{rule.kind}</Badge>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      {rule.source} · ưu tiên {rule.priority ?? 0}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleCollapsed(rule.id)}
                    className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    {collapsedRuleIds.includes(rule.id) ? (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        Mở
                      </>
                    ) : (
                      <>
                        <ChevronUp className="w-4 h-4" />
                        Thu gọn
                      </>
                    )}
                  </button>
                </div>

                {!collapsedRuleIds.includes(rule.id) && (
                  <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="md:col-span-2 space-y-1.5">
                    <Label>Tên</Label>
                    <Input value={rule.name} onChange={e => updateRule(index, { name: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Loại</Label>
                    <select
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                      value={rule.kind}
                      onChange={e => updateRule(index, { kind: e.target.value as LiveApiRule['kind'] })}
                    >
                      <option value="time">time</option>
                      <option value="date">date</option>
                      <option value="weather">weather</option>
                      <option value="fx_rate">fx_rate</option>
                      <option value="service_hours">service_hours</option>
                      <option value="service_price">service_price</option>
                      <option value="custom">custom</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Ưu tiên</Label>
                    <Input type="number" value={rule.priority ?? 0} onChange={e => updateRule(index, { priority: Number(e.target.value) })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>Provider</Label>
                    <Input value={rule.provider ?? ''} onChange={e => updateRule(index, { provider: e.target.value })} placeholder="open-meteo, frankfurter..." />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Source</Label>
                    <Input value={rule.source} onChange={e => updateRule(index, { source: e.target.value as LiveApiRule['source'] })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Default</Label>
                    <Input value={rule.defaultValue ?? ''} onChange={e => updateRule(index, { defaultValue: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Fallback keys</Label>
                    <Input
                      value={(rule.fallbackTo ?? []).join(', ')}
                      onChange={e => updateFallback(index, e.target.value)}
                      placeholder="rule-b, rule-c"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Thông báo không có dữ liệu</Label>
                    <NoDataMessageEditor value={rule.noDataMessage} onChange={value => updateRule(index, { noDataMessage: value })} />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs text-gray-500">Context mặc định</Label>
                  <div className="flex flex-wrap gap-2">
                  {(rule.config?.contextKeys?.length ? rule.config.contextKeys : DEFAULT_CONTEXT_HINTS).map((key: string) => (
                      <Badge key={key} variant="gray">{key}</Badge>
                    ))}
                  </div>
                </div>

               {hotels.length > 0 && (
  <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <Label className="text-xs text-gray-500">Phạm vi áp dụng API này</Label>
        <p className="text-xs text-gray-400 mt-0.5">Chọn một hoặc nhiều khách sạn cho riêng rule này.</p>
      </div>
      {onApplyRule && (
        <Button
          type="button"
          size="sm"
          onClick={() => onApplyRule(rule)}
          loading={applyingRuleId === rule.id}
        >
          Áp dụng API này
        </Button>
      )}
    </div>
    <label className="flex items-center gap-2 text-sm text-gray-700">
      <input
        type="checkbox"
        checked={Boolean(rule.applyAllHotels)}
        onChange={e => updateRule(index, {
          applyAllHotels: e.target.checked,
          targetHotelIds: e.target.checked ? [] : (hotelId ? [hotelId] : []),
        })}
      />
      Áp dụng cho tất cả khách sạn
    </label>
    {!rule.applyAllHotels && (
      <div className="grid gap-2 md:grid-cols-2">
        {hotels.map(hotel => {
          const checked = (rule.targetHotelIds ?? (hotelId ? [hotelId] : [])).includes(hotel.slug);
          return (
            <label key={hotel.slug} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleTargetHotel(index, hotel.slug)}
              />
              <span className="truncate">{hotel.name}</span>
            </label>
          );
        })}
      </div>
    )}
  </div>
)}

                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={Boolean(rule.enabled)}
                      onChange={e => updateRule(index, { enabled: e.target.checked })}
                    />
                    Đang bật
                  </label>
                  <Button type="button" variant="ghost" size="icon" onClick={() => removeRule(index)}>
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </Button>
                </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
