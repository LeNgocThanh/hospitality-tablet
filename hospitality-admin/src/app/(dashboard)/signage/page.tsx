'use client';

import { useEffect, useMemo, useState } from 'react';
import { MonitorPlay, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { apiKeyApi, hotelApi, signageApi, type SignageContent } from '@/api/client';

const DAYS = [
  { value: 1, label: 'T2' },
  { value: 2, label: 'T3' },
  { value: 3, label: 'T4' },
  { value: 4, label: 'T5' },
  { value: 5, label: 'T6' },
  { value: 6, label: 'T7' },
  { value: 0, label: 'CN' },
];

type HotelOption = {
  slug: string;
  name: string;
  settings?: Record<string, any>;
};

type ApiKeyOption = {
  id: string;
  label?: string;
  key?: string;
  type?: string;
  context?: {
    roomNumber?: string;
    displayLabel?: string;
    tableCode?: string;
  };
  isActive?: boolean;
};

type FormState = {
  id?: string;
  titleVi: string;
  titleEn: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  thumbnailUrl: string;
  durationSeconds: number;
  priority: number;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  days: number[];
  startTime: string;
  endTime: string;
  ctaType: 'none' | 'url' | 'service' | 'mini_app';
  ctaLabelVi: string;
  ctaLabelEn: string;
  ctaUrl: string;
  ctaServiceKey: string;
  ctaAppKey: string;
  ctaIcon: string;
  scopeType: 'all' | 'api_key' | 'room';
  scopeApiKeyIds: string[];
  scopeRoomNumbers: string;
};

const emptyForm: FormState = {
  titleVi: '',
  titleEn: '',
  mediaType: 'image',
  mediaUrl: '',
  thumbnailUrl: '',
  durationSeconds: 10,
  priority: 0,
  enabled: true,
  startsAt: '',
  endsAt: '',
  days: [],
  startTime: '',
  endTime: '',
  ctaType: 'none',
  ctaLabelVi: '',
  ctaLabelEn: '',
  ctaUrl: '',
  ctaServiceKey: '',
  ctaAppKey: '',
  ctaIcon: '',
  scopeType: 'all',
  scopeApiKeyIds: [],
  scopeRoomNumbers: '',
};

export default function SignagePage() {
  const [hotels, setHotels] = useState<HotelOption[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [items, setItems] = useState<SignageContent[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyOption[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [idleTimeoutSeconds, setIdleTimeoutSeconds] = useState(60);
  const [analyticsFrom, setAnalyticsFrom] = useState(() => toDateInput(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)));
  const [analyticsTo, setAnalyticsTo] = useState(() => toDateInput(new Date()));
  const [analytics, setAnalytics] = useState<any>({
    summary: null,
    byContent: [],
    byDevice: [],
    events: [],
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const selectedHotel = useMemo(() => hotels.find(hotel => hotel.slug === hotelSlug), [hotels, hotelSlug]);

  useEffect(() => {
    hotelApi.list().then(res => {
      const rows = Array.isArray(res.data) ? res.data : [];
      setHotels(rows);
      const first = rows[0]?.slug ?? '';
      setHotelSlug(first);
    }).catch(() => setHotels([]));
  }, []);

  useEffect(() => {
    if (!hotelSlug) return;
    void loadData();
  }, [hotelSlug]);

  async function loadData() {
    setLoading(true);
    try {
      const [hotelRes, signageRes, apiKeyRes] = await Promise.all([
        hotelApi.get(hotelSlug),
        signageApi.list(hotelSlug),
        apiKeyApi.list(hotelSlug).catch(() => ({ data: [] })),
      ]);
      setItems(signageRes.data ?? []);
      setApiKeys(Array.isArray(apiKeyRes.data) ? apiKeyRes.data : []);
      setIdleTimeoutSeconds(Number(hotelRes.data?.settings?.signage?.idleTimeoutSeconds ?? 60));
      await loadAnalytics();
    } finally {
      setLoading(false);
    }
  }

  async function loadAnalytics() {
    if (!hotelSlug) return;
    const params = {
      from: analyticsFrom ? `${analyticsFrom}T00:00:00` : undefined,
      to: analyticsTo ? `${analyticsTo}T23:59:59` : undefined,
      limit: 50,
    };
    const [summaryRes, contentRes, deviceRes, eventRes] = await Promise.all([
      signageApi.analyticsSummary(hotelSlug, params),
      signageApi.analyticsByContent(hotelSlug, params),
      signageApi.analyticsByDevice(hotelSlug, params),
      signageApi.analyticsEvents(hotelSlug, params),
    ]);
    setAnalytics({
      summary: summaryRes.data,
      byContent: contentRes.data ?? [],
      byDevice: deviceRes.data ?? [],
      events: eventRes.data ?? [],
    });
  }

  async function saveIdleSettings() {
    await hotelApi.updateSettings(hotelSlug, {
      signage: { idleTimeoutSeconds: Math.max(10, Number(idleTimeoutSeconds || 60)) },
    });
    setMessage('Đã lưu thời gian chờ.');
  }

  async function saveContent() {
    setSaving(true);
    try {
      const payload = buildPayload(form);
      if (form.id) await signageApi.update(hotelSlug, form.id, payload);
      else await signageApi.create(hotelSlug, payload);
      setForm(emptyForm);
      setMessage('Đã lưu nội dung màn hình chờ.');
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function deleteContent(id: string) {
    if (!confirm('Xóa nội dung màn hình chờ này?')) return;
    await signageApi.delete(hotelSlug, id);
    await loadData();
  }

  async function uploadMedia(file: File | undefined) {
    if (!file) return;
    const type = file.type.startsWith('video/') ? 'video' : 'image';
    const res = await signageApi.uploadMedia(hotelSlug, file, type);
    setForm(prev => ({
      ...prev,
      mediaType: type,
      mediaUrl: res.data.url,
      thumbnailUrl: res.data.url,
    }));
  }

  function editContent(item: SignageContent) {
    const range = item.schedule?.timeRanges?.[0];
    const scope = item.metadata?.signageScope ?? { type: 'all' };
    setForm({
      id: item.id,
      titleVi: item.title?.vi ?? '',
      titleEn: item.title?.en ?? '',
      mediaType: item.mediaType,
      mediaUrl: item.mediaUrl,
      thumbnailUrl: item.thumbnailUrl ?? '',
      durationSeconds: item.durationSeconds,
      priority: item.priority,
      enabled: item.enabled,
      startsAt: toDateTimeInput(item.startsAt),
      endsAt: toDateTimeInput(item.endsAt),
      days: item.schedule?.days ?? [],
      startTime: range?.start ?? '',
      endTime: range?.end ?? '',
      ctaType: item.cta?.type ?? 'none',
      ctaLabelVi: item.cta?.label?.vi ?? '',
      ctaLabelEn: item.cta?.label?.en ?? '',
      ctaUrl: item.cta?.url ?? '',
      ctaServiceKey: item.cta?.serviceKey ?? '',
      ctaAppKey: item.cta?.appKey ?? '',
      ctaIcon: item.cta?.icon ?? '',
      scopeType: scope.type === 'api_key' || scope.type === 'room' ? scope.type : 'all',
      scopeApiKeyIds: Array.isArray(scope.apiKeyIds) ? scope.apiKeyIds.map(String) : [],
      scopeRoomNumbers: Array.isArray(scope.roomNumbers) ? scope.roomNumbers.join(', ') : '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleDay(day: number) {
    setForm(prev => ({
      ...prev,
      days: prev.days.includes(day) ? prev.days.filter(item => item !== day) : [...prev.days, day],
    }));
  }

  function toggleApiKeyScope(id: string) {
    setForm(prev => ({
      ...prev,
      scopeApiKeyIds: prev.scopeApiKeyIds.includes(id)
        ? prev.scopeApiKeyIds.filter(item => item !== id)
        : [...prev.scopeApiKeyIds, id],
    }));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <MonitorPlay className="h-8 w-8 text-indigo-600" />
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Màn hình chờ Signage</h1>
              <p className="text-sm text-gray-500">Chiếu video/slide khi tablet không tương tác và mở CTA nhanh.</p>
            </div>
          </div>
        </div>
        <select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="rounded-xl border border-gray-300 px-4 py-2">
          {hotels.map(hotel => (
            <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>
          ))}
        </select>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {message}
        </div>
      )}

      <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-900">Cài đặt tablet</h2>
          <p className="text-sm text-gray-500">Sau số giây không tương tác, tablet tự bật màn hình chờ.</p>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-[220px_auto]">
          <label className="space-y-1">
            <span className="text-sm font-medium text-gray-700">Idle timeout (giây)</span>
            <input
              type="number"
              min={10}
              value={idleTimeoutSeconds}
              onChange={e => setIdleTimeoutSeconds(Number(e.target.value))}
              className="w-full rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
          <div className="flex items-end gap-3">
            <button onClick={saveIdleSettings} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white">
              <Save className="h-4 w-4" /> Lưu cài đặt
            </button>
            <span className="pb-2 text-sm text-gray-500">{selectedHotel?.name}</span>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-900">{form.id ? 'Sửa nội dung' : 'Thêm nội dung'}</h2>
          <p className="text-sm text-gray-500">Media có thể là ảnh hoặc video. CTA có thể mở link, service form hoặc mini-app.</p>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-2">
          <TextInput label="Tiêu đề VI" value={form.titleVi} onChange={value => setForm(prev => ({ ...prev, titleVi: value }))} />
          <TextInput label="Tiêu đề EN" value={form.titleEn} onChange={value => setForm(prev => ({ ...prev, titleEn: value }))} />
          <label className="space-y-1">
            <span className="text-sm font-medium text-gray-700">Loại media</span>
            <select value={form.mediaType} onChange={e => setForm(prev => ({ ...prev, mediaType: e.target.value as any }))} className="w-full rounded-xl border border-gray-300 px-3 py-2">
              <option value="image">Ảnh</option>
              <option value="video">Video</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-sm font-medium text-gray-700">Upload Cloudinary</span>
            <input type="file" accept="image/*,video/*" onChange={e => uploadMedia(e.target.files?.[0])} className="w-full rounded-xl border border-gray-300 px-3 py-2" />
          </label>
          <TextInput label="Media URL" value={form.mediaUrl} onChange={value => setForm(prev => ({ ...prev, mediaUrl: value }))} />
          <TextInput label="Thumbnail URL" value={form.thumbnailUrl} onChange={value => setForm(prev => ({ ...prev, thumbnailUrl: value }))} />
          <TextInput label="Thời lượng mỗi slide (giây)" type="number" value={String(form.durationSeconds)} onChange={value => setForm(prev => ({ ...prev, durationSeconds: Number(value) }))} />
          <TextInput label="Thứ tự ưu tiên" type="number" value={String(form.priority)} onChange={value => setForm(prev => ({ ...prev, priority: Number(value) }))} />
          <TextInput label="Bắt đầu" type="datetime-local" value={form.startsAt} onChange={value => setForm(prev => ({ ...prev, startsAt: value }))} />
          <TextInput label="Kết thúc" type="datetime-local" value={form.endsAt} onChange={value => setForm(prev => ({ ...prev, endsAt: value }))} />
          <TextInput label="Giờ bắt đầu trong ngày" type="time" value={form.startTime} onChange={value => setForm(prev => ({ ...prev, startTime: value }))} />
          <TextInput label="Giờ kết thúc trong ngày" type="time" value={form.endTime} onChange={value => setForm(prev => ({ ...prev, endTime: value }))} />
          <div className="md:col-span-2">
            <span className="text-sm font-medium text-gray-700">Ngày áp dụng</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {DAYS.map(day => (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => toggleDay(day.value)}
                  className={`rounded-full px-3 py-1 text-sm ${form.days.includes(day.value) ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-700'}`}
                >
                  {day.label}
                </button>
              ))}
              <button type="button" onClick={() => setForm(prev => ({ ...prev, days: [] }))} className="rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-700">
                Tất cả ngày
              </button>
            </div>
          </div>
          <div className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 md:col-span-2">
            <div>
              <span className="text-sm font-semibold text-gray-800">Phạm vi hiển thị</span>
              <p className="text-xs text-gray-500">Nội dung theo tablet/phòng sẽ được ưu tiên trước nội dung chung.</p>
            </div>
            <label className="space-y-1">
              <span className="text-sm font-medium text-gray-700">Áp dụng cho</span>
              <select
                value={form.scopeType}
                onChange={e => setForm(prev => ({ ...prev, scopeType: e.target.value as any }))}
                className="w-full rounded-xl border border-gray-300 px-3 py-2"
              >
                <option value="all">Tất cả tablet của khách sạn</option>
                <option value="api_key">Một số tablet/API key</option>
                <option value="room">Một số phòng</option>
              </select>
            </label>
            {form.scopeType === 'api_key' && (
              <div className="grid gap-2 md:grid-cols-2">
                {apiKeys.length === 0 && <div className="text-sm text-gray-500">Chưa có API key để chọn.</div>}
                {apiKeys.map(item => (
                  <label key={item.id} className="flex items-start gap-2 rounded-xl border border-gray-200 bg-white p-3 text-sm">
                    <input
                      type="checkbox"
                      checked={form.scopeApiKeyIds.includes(item.id)}
                      onChange={() => toggleApiKeyScope(item.id)}
                      className="mt-1"
                    />
                    <span>
                      <span className="font-semibold text-gray-900">{formatApiKeyLabel(item)}</span>
                      <span className="block text-xs text-gray-500">{item.context?.roomNumber ? `Phòng ${item.context.roomNumber}` : item.type || 'tablet'}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {form.scopeType === 'room' && (
              <TextInput
                label="Danh sách phòng"
                value={form.scopeRoomNumbers}
                onChange={value => setForm(prev => ({ ...prev, scopeRoomNumbers: value }))}
                placeholder="VD: 201, 305, 402"
              />
            )}
          </div>
          <label className="space-y-1">
            <span className="text-sm font-medium text-gray-700">CTA</span>
            <select value={form.ctaType} onChange={e => setForm(prev => ({ ...prev, ctaType: e.target.value as any }))} className="w-full rounded-xl border border-gray-300 px-3 py-2">
              <option value="none">Không có</option>
              <option value="url">Mở URL</option>
              <option value="service">Mở service form</option>
              <option value="mini_app">Mở mini-app</option>
            </select>
          </label>
          <TextInput label="Icon CTA" value={form.ctaIcon} onChange={value => setForm(prev => ({ ...prev, ctaIcon: value }))} placeholder="VD: 🍽️" />
          <TextInput label="CTA label VI" value={form.ctaLabelVi} onChange={value => setForm(prev => ({ ...prev, ctaLabelVi: value }))} />
          <TextInput label="CTA label EN" value={form.ctaLabelEn} onChange={value => setForm(prev => ({ ...prev, ctaLabelEn: value }))} />
          {form.ctaType === 'url' && <TextInput label="URL" value={form.ctaUrl} onChange={value => setForm(prev => ({ ...prev, ctaUrl: value }))} />}
          {form.ctaType === 'service' && <TextInput label="Service key" value={form.ctaServiceKey} onChange={value => setForm(prev => ({ ...prev, ctaServiceKey: value }))} />}
          {form.ctaType === 'mini_app' && <TextInput label="Mini-app key" value={form.ctaAppKey} onChange={value => setForm(prev => ({ ...prev, ctaAppKey: value }))} />}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.enabled} onChange={e => setForm(prev => ({ ...prev, enabled: e.target.checked }))} />
            <span className="text-sm font-medium text-gray-700">Đang bật</span>
          </label>
        </div>
        <div className="flex justify-end gap-3 border-t border-gray-100 px-5 py-4">
          <button onClick={() => setForm(emptyForm)} className="rounded-xl border border-gray-300 px-4 py-2">Làm mới</button>
          <button onClick={saveContent} disabled={saving || !form.mediaUrl} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
            {form.id ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {saving ? 'Đang lưu...' : form.id ? 'Lưu thay đổi' : 'Thêm nội dung'}
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <h2 className="font-semibold text-gray-900">Danh sách nội dung</h2>
            <p className="text-sm text-gray-500">{items.length} nội dung đã cấu hình.</p>
          </div>
          <button onClick={loadData} className="inline-flex items-center gap-2 rounded-xl border border-gray-300 px-3 py-2">
            <RefreshCw className="h-4 w-4" /> Tải lại
          </button>
        </div>
        <div className="divide-y divide-gray-100">
          {loading && <div className="p-5 text-gray-500">Đang tải...</div>}
          {!loading && items.length === 0 && <div className="p-5 text-gray-500">Chưa có nội dung màn hình chờ.</div>}
          {items.map(item => (
            <div key={item.id} className="grid gap-4 p-5 md:grid-cols-[160px_1fr_auto]">
              <div className="overflow-hidden rounded-2xl bg-gray-100">
                {item.mediaType === 'video' && isYouTubeUrl(item.mediaUrl) ? (
                  <iframe src={toEmbedUrl(item.mediaUrl)} title={item.title?.vi || 'Signage'} className="h-28 w-full border-0" />
                ) : item.mediaType === 'video' ? (
                  <video src={item.mediaUrl} className="h-28 w-full object-cover" muted />
                ) : (
                  <img src={item.thumbnailUrl || item.mediaUrl} alt={item.title?.vi || 'Signage'} className="h-28 w-full object-cover" />
                )}
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-gray-900">{item.title?.vi || item.title?.en || item.mediaUrl}</p>
                  <span className={`rounded-full px-2 py-1 text-xs ${item.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {item.enabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                  <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs text-indigo-700">{item.mediaType}</span>
                </div>
                <p className="break-all text-sm text-gray-500">{item.mediaUrl}</p>
                <p className="text-sm text-gray-600">
                  {item.durationSeconds}s · Ưu tiên {item.priority} · {formatSchedule(item)}
                </p>
                <p className="text-sm text-purple-700">{formatScope(item, apiKeys)}</p>
                {item.cta?.type && (
                  <p className="text-sm text-indigo-700">
                    CTA: {item.cta.icon} {item.cta.label?.vi || item.cta.type} {item.cta.appKey || item.cta.serviceKey || item.cta.url}
                  </p>
                )}
              </div>
              <div className="flex items-start gap-2">
                <button onClick={() => editContent(item)} className="rounded-xl border border-gray-300 px-3 py-2 text-sm">Sửa</button>
                <button onClick={() => deleteContent(item.id)} className="rounded-xl border border-red-200 px-3 py-2 text-sm text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-semibold text-gray-900">Báo cáo hiệu quả signage</h2>
            <p className="text-sm text-gray-500">Theo dõi lượt chiếu, lượt bấm CTA và hiệu quả theo tablet/phòng.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <TextInput label="Từ ngày" type="date" value={analyticsFrom} onChange={setAnalyticsFrom} />
            <TextInput label="Đến ngày" type="date" value={analyticsTo} onChange={setAnalyticsTo} />
            <button onClick={loadAnalytics} className="mb-1 inline-flex items-center gap-2 rounded-xl border border-gray-300 px-3 py-2">
              <RefreshCw className="h-4 w-4" /> Lọc
            </button>
          </div>
        </div>
        <div className="space-y-5 p-5">
          <div className="grid gap-3 md:grid-cols-4">
            <MetricCard label="Lượt hiển thị" value={analytics.summary?.shown ?? 0} />
            <MetricCard label="Lượt thoát" value={analytics.summary?.dismissed ?? 0} />
            <MetricCard label="Bấm CTA" value={analytics.summary?.ctaClicked ?? 0} />
            <MetricCard label="CTR" value={`${Math.round(Number(analytics.summary?.ctr ?? 0) * 100)}%`} />
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <AnalyticsTable
              title="Theo nội dung"
              emptyText="Chưa có event theo nội dung."
              rows={analytics.byContent}
              columns={[
                { key: 'title', label: 'Nội dung', render: row => row.title?.vi || row.title?.en || row.contentId || '—' },
                { key: 'shown', label: 'Hiển thị' },
                { key: 'ctaClicked', label: 'CTA' },
                { key: 'ctr', label: 'CTR', render: row => `${Math.round(Number(row.ctr ?? 0) * 100)}%` },
              ]}
            />
            <AnalyticsTable
              title="Theo tablet/phòng"
              emptyText="Chưa có event theo tablet/phòng."
              rows={analytics.byDevice}
              columns={[
                { key: 'apiKeyLabel', label: 'Tablet', render: row => row.apiKeyLabel || row.apiKeyId || '—' },
                { key: 'roomNumber', label: 'Phòng', render: row => row.roomNumber || '—' },
                { key: 'shown', label: 'Hiển thị' },
                { key: 'ctaClicked', label: 'CTA' },
              ]}
            />
          </div>
          <div className="rounded-2xl border border-gray-100">
            <div className="border-b border-gray-100 px-4 py-3 font-semibold text-gray-900">Event gần đây</div>
            <div className="divide-y divide-gray-100">
              {analytics.events.length === 0 && <div className="p-4 text-sm text-gray-500">Chưa có event signage.</div>}
              {analytics.events.map((event: any) => (
                <div key={event.id} className="grid gap-2 p-4 text-sm md:grid-cols-[180px_1fr_180px]">
                  <div className="font-semibold text-gray-900">{event.eventType}</div>
                  <div className="text-gray-600">
                    {event.contentTitle?.vi || event.contentTitle?.en || event.contentId || '—'}
                    <span className="ml-2 text-gray-400">{event.apiKeyLabel || event.roomNumber || ''}</span>
                  </div>
                  <div className="text-gray-500">{formatDateTime(event.createdAt)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function TextInput({ label, value, onChange, type = 'text', placeholder }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string }) {
  return (
    <label className="space-y-1">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="w-full rounded-xl border border-gray-300 px-3 py-2"
      />
    </label>
  );
}

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4">
      <div className="text-sm text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-gray-900">{value}</div>
    </div>
  );
}

function AnalyticsTable({
  title,
  emptyText,
  rows,
  columns,
}: {
  title: string;
  emptyText: string;
  rows: any[];
  columns: Array<{ key: string; label: string; render?: (row: any) => any }>;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-gray-100">
      <div className="border-b border-gray-100 px-4 py-3 font-semibold text-gray-900">{title}</div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 text-gray-500">
            <tr>
              {columns.map(column => (
                <th key={column.key} className="px-4 py-3 font-medium">{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-4 py-4 text-gray-500">{emptyText}</td>
              </tr>
            )}
            {rows.map((row, index) => (
              <tr key={row.contentId || row.apiKeyId || index}>
                {columns.map(column => (
                  <td key={column.key} className="px-4 py-3 text-gray-700">
                    {column.render ? column.render(row) : row[column.key] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function buildPayload(form: FormState): Partial<SignageContent> {
  return {
    title: { vi: form.titleVi, en: form.titleEn || form.titleVi },
    mediaType: form.mediaType,
    mediaUrl: form.mediaUrl,
    thumbnailUrl: form.thumbnailUrl || undefined,
    durationSeconds: Number(form.durationSeconds || 10),
    priority: Number(form.priority || 0),
    enabled: form.enabled,
    startsAt: form.startsAt || null,
    endsAt: form.endsAt || null,
    schedule: {
      ...(form.days.length ? { days: form.days } : {}),
      ...(form.startTime && form.endTime ? { timeRanges: [{ start: form.startTime, end: form.endTime }] } : {}),
    },
    cta: form.ctaType === 'none' ? null : {
      type: form.ctaType,
      label: { vi: form.ctaLabelVi, en: form.ctaLabelEn || form.ctaLabelVi },
      icon: form.ctaIcon || undefined,
      url: form.ctaUrl || undefined,
      serviceKey: form.ctaServiceKey || undefined,
      appKey: form.ctaAppKey || undefined,
    },
    metadata: {
      signageScope: buildSignageScope(form),
    },
  };
}

function buildSignageScope(form: FormState) {
  if (form.scopeType === 'api_key') return { type: 'api_key', apiKeyIds: form.scopeApiKeyIds };
  if (form.scopeType === 'room') return { type: 'room', roomNumbers: splitList(form.scopeRoomNumbers) };
  return { type: 'all' };
}

function splitList(value: string) {
  return value.split(/[\n,]+/).map(item => item.trim()).filter(Boolean);
}

function formatApiKeyLabel(item: ApiKeyOption) {
  return item.label || item.context?.displayLabel || item.context?.tableCode || item.key || item.id;
}

function formatScope(item: SignageContent, apiKeys: ApiKeyOption[]) {
  const scope = item.metadata?.signageScope;
  if (scope?.type === 'api_key') {
    const ids: string[] = Array.isArray(scope.apiKeyIds) ? scope.apiKeyIds.map(String) : [];
    const labels = ids.map(id => formatApiKeyLabel(apiKeys.find(item => item.id === id) || { id })).join(', ');
    return `Phạm vi: tablet/API key ${labels || 'chưa chọn'}`;
  }
  if (scope?.type === 'room') {
    const rooms = Array.isArray(scope.roomNumbers) ? scope.roomNumbers.join(', ') : '';
    return `Phạm vi: phòng ${rooms || 'chưa chọn'}`;
  }
  return 'Phạm vi: tất cả tablet';
}

function toDateTimeInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 16);
}

function toDateInput(value: Date) {
  return value.toISOString().slice(0, 10);
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('vi-VN');
}

function formatSchedule(item: SignageContent) {
  const days = item.schedule?.days?.length
    ? item.schedule.days.map(day => DAYS.find(item => item.value === day)?.label ?? day).join(', ')
    : 'Tất cả ngày';
  const ranges = item.schedule?.timeRanges?.map(range => `${range.start}-${range.end}`).join(', ') || 'cả ngày';
  return `${days} · ${ranges}`;
}

function isYouTubeUrl(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return ['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host);
  } catch {
    return false;
  }
}

function toEmbedUrl(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const videoId = parsed.searchParams.get('v');
      if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`;
    }
    if (host === 'youtu.be') {
      const videoId = parsed.pathname.split('/').filter(Boolean)[0];
      if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`;
    }
    return url;
  } catch {
    return url;
  }
}
