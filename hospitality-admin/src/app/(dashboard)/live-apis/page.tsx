'use client';

import { useEffect, useMemo, useState } from 'react';
import { hotelApi } from '@/api/client';
import type { Hotel, LiveApiRule } from '@/types';
import { Card, CardHeader, CardTitle, CardContent, Button, Input, Label, Spinner, Toast } from '@/components/ui';
import { LiveApiRegistryEditor } from '@/components/hotels/LiveApiRegistryEditor';

const DEFAULT_RULES: LiveApiRule[] = [
  {
    id: 'time-live',
    name: 'Giờ hệ thống',
    kind: 'time',
    enabled: true,
    priority: 1,
    source: 'live_api',
    provider: 'system-clock',
    fallbackTo: ['time-fixed'],
    noDataMessage: { vi: 'Không có dữ liệu thời gian hệ thống', en: 'No system time data' },
  },
  {
    id: 'time-fixed',
    name: 'Giờ fallback',
    kind: 'time',
    enabled: true,
    priority: 2,
    source: 'fixed',
    defaultValue: '',
    noDataMessage: { vi: 'Không đủ dữ liệu thời gian', en: 'Not enough time data' },
  },
  {
    id: 'date-live',
    name: 'Ngày hệ thống',
    kind: 'date',
    enabled: true,
    priority: 1,
    source: 'live_api',
    provider: 'system-clock',
    fallbackTo: ['date-fixed'],
    noDataMessage: { vi: 'Không có dữ liệu ngày tháng hệ thống', en: 'No system date data' },
  },
  {
    id: 'date-fixed',
    name: 'Ngày fallback',
    kind: 'date',
    enabled: true,
    priority: 2,
    source: 'fixed',
    defaultValue: '',
    noDataMessage: { vi: 'Không đủ dữ liệu ngày tháng', en: 'Not enough date data' },
  },
  {
    id: 'weather-live',
    name: 'Weather Live',
    kind: 'weather',
    enabled: true,
    priority: 1,
    source: 'live_api',
    provider: 'open-meteo',
    fallbackTo: ['weather-config', 'weather-fixed'],
    noDataMessage: { vi: 'Không có dữ liệu thời tiết', en: 'No weather data' },
  },
  {
    id: 'weather-config',
    name: 'Weather Config',
    kind: 'weather',
    enabled: true,
    priority: 2,
    source: 'hotel_config',
    fallbackTo: ['weather-fixed'],
  },
  {
    id: 'weather-fixed',
    name: 'Weather Fixed',
    kind: 'weather',
    enabled: true,
    priority: 3,
    source: 'fixed',
    defaultValue: 'Trời đẹp, nắng nhẹ',
    noDataMessage: { vi: 'Không đủ dữ liệu thời tiết', en: 'Not enough weather data' },
  },
  {
    id: 'fx-live',
    name: 'FX Live',
    kind: 'fx_rate',
    enabled: true,
    priority: 1,
    source: 'live_api',
    provider: 'open-er-api',
    fallbackTo: ['fx-config', 'fx-fixed'],
    noDataMessage: { vi: 'Không có dữ liệu tỷ giá', en: 'No FX data' },
  },
  {
    id: 'fx-config',
    name: 'FX Config',
    kind: 'fx_rate',
    enabled: true,
    priority: 2,
    source: 'hotel_config',
    fallbackTo: ['fx-fixed'],
  },
  {
    id: 'fx-fixed',
    name: 'FX Fixed',
    kind: 'fx_rate',
    enabled: true,
    priority: 3,
    source: 'fixed',
    defaultValue: '25500',
    noDataMessage: { vi: 'Không đủ dữ liệu tỷ giá', en: 'Not enough FX data' },
  },
];

export default function LiveApisPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotelId, setSelectedHotelId] = useState('');
  const [rules, setRules] = useState<LiveApiRule[]>(DEFAULT_RULES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applyingRuleId, setApplyingRuleId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    try {
      const res = await hotelApi.list();
      const list = res.data ?? [];
      setHotels(list);
      const firstHotel = list[0];
      setSelectedHotelId(firstHotel?.id ?? '');
      if (firstHotel) {
        const liveRes = await hotelApi.listLiveApis(firstHotel.slug);
        setRules(enrichRules(mergePresetRules(liveRes.data ?? [], firstHotel.slug), firstHotel.slug));
      }
    } catch (error) {
      setToast({ msg: 'Không tải được danh sách khách sạn', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  const selectedHotel = useMemo(
    () => hotels.find(hotel => hotel.id === selectedHotelId) ?? null,
    [hotels, selectedHotelId],
  );

  function getRuleKey(rule: LiveApiRule) {
    return String(rule.config?.ruleKey ?? rule.id);
  }

  function enrichRules(sourceRules: LiveApiRule[], fallbackHotelSlug?: string) {
    return sourceRules.map(rule => {
      const ruleKey = getRuleKey(rule);
      return {
        ...rule,
        config: { ...(rule.config ?? {}), ruleKey },
        targetHotelIds: rule.targetHotelIds ?? (fallbackHotelSlug ? [fallbackHotelSlug] : []),
      };
    });
  }

  function mergePresetRules(sourceRules: LiveApiRule[], fallbackHotelSlug?: string) {
    const existingKeys = new Set(sourceRules.map(rule => `${rule.kind}:${rule.source}:${getRuleKey(rule)}`));
    const merged = [...sourceRules];

    for (const preset of DEFAULT_RULES) {
      const presetKey = `${preset.kind}:${preset.source}:${getRuleKey(preset)}`;
      if (!existingKeys.has(presetKey)) {
        merged.push({
          ...preset,
          targetHotelIds: fallbackHotelSlug ? [fallbackHotelSlug] : [],
          config: { ...(preset.config ?? {}), ruleKey: getRuleKey(preset) },
        });
      }
    }

    return merged;
  }

  function cleanRuleForSave(rule: LiveApiRule): LiveApiRule {
    const ruleKey = getRuleKey(rule);
    const { applyAllHotels, targetHotelIds, ...persisted } = rule;
    return {
      ...persisted,
      config: { ...(rule.config ?? {}), ruleKey },
    };
  }

  async function saveTarget(targetHotels: Hotel[]) {
    setSaving(true);
    try {
      for (const hotel of targetHotels) {
        await hotelApi.replaceLiveApis(hotel.slug, rules.map(rule => cleanRuleForSave(rule)));
      }
      setToast({ msg: `Đã áp dụng cho ${targetHotels.length} khách sạn`, type: 'success' });
    } catch (error) {
      setToast({ msg: 'Lưu Live APIs thất bại', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function applySingleRule(rule: LiveApiRule) {
    const selectedTargetIds = rule.targetHotelIds ?? (selectedHotel ? [selectedHotel.slug] : []);
    const targetHotels = rule.applyAllHotels
      ? hotels
      : hotels.filter(hotel => selectedTargetIds.includes(hotel.slug));

    if (targetHotels.length === 0) {
   setToast({ msg: 'Hãy chọn ít nhất một khách sạn cho API này', type: 'error' });
      return;
    }

    setApplyingRuleId(rule.id);
    try {
      const ruleKey = getRuleKey(rule);
      const nextRule = cleanRuleForSave(rule);

      for (const hotel of targetHotels) {
        const liveRes = await hotelApi.listLiveApis(hotel.slug);
        const existingRules = enrichRules(liveRes.data ?? [], hotel.slug);
        const hasRule = existingRules.some(existing => getRuleKey(existing) === ruleKey);
        const nextRules = hasRule
          ? existingRules.map(existing => (getRuleKey(existing) === ruleKey ? nextRule : cleanRuleForSave(existing)))
          : [...existingRules.map(existing => cleanRuleForSave(existing)), nextRule];

        await hotelApi.replaceLiveApis(hotel.slug, nextRules.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)));
      }

      setRules(prev => prev.map(item => (
        item.id === rule.id ? { ...item, config: { ...(item.config ?? {}), ruleKey } } : item
      )));
setToast({ msg: `Đã áp dụng "${rule.name}" cho ${targetHotels.length} khách sạn`, type: 'success' });
} catch (error) {
  setToast({ msg: 'Áp dụng API thất bại', type: 'error' });
} finally {
  setApplyingRuleId(null);
    }
  }

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center"><Spinner /></div>;
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Live APIs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            Time/date dùng “system clock” theo timezone khách sạn, không cần API bên ngoài.
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Khách sạn mẫu</Label>
              <Input value={selectedHotel?.name ?? ''} readOnly />
            </div>
            <div className="space-y-1.5">
              <Label>Hotel ID</Label>
              <Input value={selectedHotel?.slug ?? ''} readOnly />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => saveTarget(selectedHotel ? [selectedHotel] : [])} loading={saving}>
              Lưu cho khách sạn này
            </Button>
          </div>
        </CardContent>
      </Card>

      <LiveApiRegistryEditor
        rules={rules}
        hotelName={selectedHotel?.name}
        hotelId={selectedHotel?.slug}
        hotels={hotels}
        applyingRuleId={applyingRuleId}
        onChange={setRules}
        onApplyRule={applySingleRule}
      />

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
