'use client';

import { useEffect, useMemo, useState } from 'react';
import { analyticsApi, apiKeyApi, conversationApi, hotelApi, restaurantApi } from '@/api/client';
import type { Conversation, ConversationLifecycle, FoodOrder, Hotel, MiniAppCatalog, ServiceSubmission } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Spinner } from '@/components/ui';
import { ClipboardList, MessageSquare, RefreshCw, Search, ShoppingBag, Tablet, UserRound } from 'lucide-react';
import { formatDate } from '@/lib/utils';

type ApiKeyDevice = {
  id: string;
  label: string;
  type: string;
  hotelId: string;
  isActive: boolean;
  lastUsedAt?: string;
  requestCount?: number;
};

type LifecyclePageData = {
  items: ConversationLifecycle[];
  total: number;
  page: number;
  limit: number;
  pages: number;
};

type InboxTimelineItem =
  | { id: string; type: 'conversation'; createdAt: string; conversation: Conversation }
  | { id: string; type: 'service'; createdAt: string; submission: ServiceSubmission }
  | { id: string; type: 'food_order'; createdAt: string; order: FoodOrder };

function pickLocalizedText(value: string | Record<string, string> | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function statusVariant(status?: string) {
  if (['active', 'reopened', 'submitted', 'accepted', 'processing', 'preparing', 'ready', 'served'].includes(status ?? '')) return 'warning';
  if (['closed', 'completed', 'paid'].includes(status ?? '')) return 'success';
  if (['idle', 'draft', 'sent'].includes(status ?? '')) return 'info';
  if (['cancelled', 'failed', 'voided', 'refunded'].includes(status ?? '')) return 'danger';
  return 'gray';
}

function firstText(item: ConversationLifecycle) {
  return item.firstUserText || item.summary?.firstUserText || item.summary?.lastUserText || item.sessionId;
}

function formatMoney(value?: string, currency = 'VND') {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return `0 ${currency}`;
  return `${amount.toLocaleString('vi-VN')} ${currency}`;
}

function orderSessionId(order: FoodOrder) {
  return order.metadata?.sessionId ?? order.metadata?.sourceSessionId ?? '';
}

function orderApiKeyId(order: FoodOrder) {
  return order.metadata?.sourceApiKeyId ?? '';
}

function orderApiKeyLabel(order: FoodOrder) {
  return order.metadata?.sourceApiKeyLabel ?? order.metadata?.apiKeyLabel ?? '';
}

function orderTitle(order: FoodOrder) {
  return [order.orderCode, order.tableCode ? `Bàn ${order.tableCode}` : '', order.roomNumber ? `Phòng ${order.roomNumber}` : '']
    .filter(Boolean)
    .join(' · ');
}

function lifecycleApiKeyId(item: ConversationLifecycle) {
  return item.context?.apiKeyId ?? item.context?.sourceApiKeyId ?? '';
}

function buildDerivedDevices(
  hotelId: string,
  lifecycleItems: ConversationLifecycle[],
  submissionItems: ServiceSubmission[],
  orderItems: FoodOrder[],
): ApiKeyDevice[] {
  const devices = new Map<string, ApiKeyDevice>();
  const add = (id?: string, label?: string, type?: string, lastUsedAt?: string) => {
    if (!id) return;
    const current = devices.get(id);
    const nextLastUsedAt = [current?.lastUsedAt, lastUsedAt].filter(Boolean).sort().at(-1);
    devices.set(id, {
      id,
      label: label || current?.label || id,
      type: type || current?.type || 'tablet',
      hotelId,
      isActive: true,
      lastUsedAt: nextLastUsedAt,
      requestCount: current?.requestCount ?? 0,
    });
  };
  lifecycleItems.forEach(item => add(lifecycleApiKeyId(item), undefined, 'tablet', item.lastActivityAt ?? item.updatedAt));
  submissionItems.forEach(item => add(item.sourceApiKeyId, item.sourceApiKeyLabel, item.sourceApiKeyType, item.submittedAt ?? item.updatedAt ?? item.createdAt));
  orderItems.forEach(item => add(orderApiKeyId(item), orderApiKeyLabel(item), 'tablet', item.updatedAt ?? item.createdAt));
  return Array.from(devices.values());
}

function dateStartIso(value: string) {
  return value ? new Date(`${value}T00:00:00`).toISOString() : undefined;
}

function dateEndIso(value: string) {
  return value ? new Date(`${value}T23:59:59.999`).toISOString() : undefined;
}

type FoodOrderSla = {
  state: 'none' | 'ok' | 'warning' | 'overdue';
  label: string;
  minutesLeft: number | null;
};

function foodOrderSla(order: FoodOrder, catalog?: MiniAppCatalog | null): FoodOrderSla {
  const rule = catalog?.sla?.[order.status] ?? {};
  let dueMin = 0;
  let label = '';

  if (order.status === 'draft') {
    // Order đầu của bàn chưa mở (T2): dùng SLA `draft`, không có thì dùng SLA nhận order.
    dueMin = Number(rule.responseDueMin ?? catalog?.sla?.submitted?.responseDueMin ?? 0);
    label = 'Cần xác nhận order bàn';
  } else if (order.status === 'submitted') {
    dueMin = Number(rule.responseDueMin ?? 0);
    label = 'Cần nhận order';
  } else if (['accepted', 'preparing', 'ready'].includes(order.status)) {
    dueMin = Number(rule.nextStepDueMin ?? 0);
    label = 'Cần chuyển bước tiếp theo';
  } else if (order.status === 'served' && order.paymentStatus !== 'paid') {
    dueMin = Number(rule.paymentReminderMin ?? 0);
    label = 'Cần nhắc thanh toán';
  }

  if (!dueMin || dueMin <= 0) return { state: 'none', label: '', minutesLeft: null };

  const baseTime = new Date(order.updatedAt ?? order.createdAt).getTime();
  if (!Number.isFinite(baseTime)) return { state: 'none', label: '', minutesLeft: null };

  const minutesLeft = Math.ceil((baseTime + dueMin * 60_000 - Date.now()) / 60_000);
  const warningBeforeMin = Number(rule.warningBeforeMin ?? 2);
  const state = minutesLeft < 0 ? 'overdue' : minutesLeft <= warningBeforeMin ? 'warning' : 'ok';
  return { state, label, minutesLeft };
}

function foodOrderSlaText(sla: FoodOrderSla) {
  if (sla.state === 'overdue') return `${sla.label} · quá hạn ${Math.abs(sla.minutesLeft ?? 0)} phút`;
  if (sla.state === 'warning') return `${sla.label} · còn ${sla.minutesLeft} phút`;
  return sla.label;
}

function FoodOrderSlaBadge({ order, catalog }: { order: FoodOrder; catalog?: MiniAppCatalog | null }) {
  const sla = foodOrderSla(order, catalog);
  if (sla.state === 'none' || sla.state === 'ok') return null;
  return <Badge variant={sla.state === 'overdue' ? 'danger' : 'warning'}>{foodOrderSlaText(sla)}</Badge>;
}

function FoodOrderDetail({ order, catalog }: { order: FoodOrder; catalog?: MiniAppCatalog | null }) {
  const sla = foodOrderSla(order, catalog);
  return (
    <div className="mt-2 space-y-2 text-sm text-gray-700">
      <p>{formatMoney(order.total, order.currency)} · Thanh toán: {order.paymentStatus}</p>
      <p>{[order.guestName, order.guestPhone, order.roomNumber ? `Phòng ${order.roomNumber}` : '', orderSessionId(order)].filter(Boolean).join(' · ') || '—'}</p>
      {sla.state !== 'none' && sla.state !== 'ok' && (
        <p className={`rounded-lg p-3 ${sla.state === 'overdue' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
          {foodOrderSlaText(sla)}
        </p>
      )}
      {!!order.items?.length && (
        <div className="rounded-lg bg-gray-50 p-3">
          {order.items.map(orderItem => (
            <div key={orderItem.id} className="flex justify-between gap-3 py-1">
              <span>{pickLocalizedText(orderItem.itemSnapshot?.name) || orderItem.itemSnapshot?.sku || orderItem.itemId} x{orderItem.quantity}</span>
              <span>{formatMoney(orderItem.lineTotal, order.currency)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function GuestInboxPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotel, setSelectedHotel] = useState('');
  const [devices, setDevices] = useState<ApiKeyDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<ApiKeyDevice | null>(null);
  const [lifecycles, setLifecycles] = useState<LifecyclePageData | null>(null);
  const [allSubmissions, setAllSubmissions] = useState<ServiceSubmission[]>([]);
  const [allOrders, setAllOrders] = useState<FoodOrder[]>([]);
  const [miniApps, setMiniApps] = useState<MiniAppCatalog[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [devicePage, setDevicePage] = useState(1);
  const [timelinePage, setTimelinePage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => { loadHotels(); }, []);
  useEffect(() => { if (selectedHotel) loadInbox(); }, [selectedHotel]);

  async function loadHotels() {
    setLoading(true);
    try {
      const res = await hotelApi.list();
      const rows = res.data ?? [];
      setHotels(rows);
      setSelectedHotel(current => current || rows[0]?.slug || '');
    } finally {
      setLoading(false);
    }
  }

  async function loadInbox() {
    if (!selectedHotel) return;
    setLoading(true);
    try {
      const from = dateStartIso(fromDate);
      const to = dateEndIso(toDate);
      const [deviceRes, lifecycleRes, submissionRes, orderRes, miniAppRes] = await Promise.all([
        apiKeyApi.list(selectedHotel).catch(() => null),
        analyticsApi.lifecycle(selectedHotel, 1, 200).catch(() => null),
        hotelApi.serviceSubmissions(selectedHotel, undefined, undefined, from, to).catch(() => null),
        restaurantApi.listOrders(selectedHotel, { from, to }).catch(() => null),
        hotelApi.listMiniAppCatalogs().catch(() => null),
      ]);
      const lifecycleData = lifecycleRes?.data ?? { items: [], total: 0, page: 1, limit: 200, pages: 1 };
      const submissions = Array.isArray(submissionRes?.data) ? submissionRes.data : [];
      const orders = Array.isArray(orderRes?.data) ? orderRes.data : [];
      const apiDevices = (deviceRes?.data ?? []).filter((item: ApiKeyDevice) => item.type === 'tablet' || item.type === 'staff_device');
      const derivedDevices = buildDerivedDevices(selectedHotel, lifecycleData.items ?? [], submissions, orders);
      const nextDevices = Array.from(new Map([...derivedDevices, ...apiDevices].map((item: ApiKeyDevice) => [item.id, item])).values());
      setDevices(nextDevices);
      setLifecycles(lifecycleData);
      setAllSubmissions(submissions);
      setAllOrders(orders);
      setMiniApps(Array.isArray(miniAppRes?.data) ? miniAppRes.data : []);
      setDevicePage(1);
      setTimelinePage(1);
      const nextSelected = selectedDevice && nextDevices.some((item: ApiKeyDevice) => item.id === selectedDevice.id)
        ? selectedDevice
        : nextDevices[0] ?? null;
      setSelectedDevice(nextSelected);
      if (nextSelected) await loadDeviceConversations(nextSelected.id, lifecycleData.items ?? [], submissions, orders);
    } finally {
      setLoading(false);
    }
  }

  async function openDevice(device: ApiKeyDevice) {
    setSelectedDevice(device);
    setTimelinePage(1);
    await loadDeviceConversations(device.id, lifecycles?.items ?? [], allSubmissions, allOrders);
  }

  async function loadDeviceConversations(
    deviceId: string,
    lifecycleItems: ConversationLifecycle[],
    submissionItems: ServiceSubmission[],
    orderItems: FoodOrder[],
  ) {
    setDetailLoading(true);
    try {
      const from = dateStartIso(fromDate);
      const to = dateEndIso(toDate);
      const sessionIds = deviceSessionIds(deviceId, lifecycleItems, submissionItems, orderItems);
      const responses = await Promise.all(
        sessionIds.slice(0, 20).map(sessionId =>
          conversationApi.list(selectedHotel, { page: 1, limit: 80, sessionId, from, to }).catch(() => null),
        ),
      );
      setConversations(responses.flatMap(res => res?.data?.items ?? []));
    } finally {
      setDetailLoading(false);
    }
  }

  function deviceSessionIds(
    deviceId: string,
    lifecycleItems = lifecycles?.items ?? [],
    submissionItems = allSubmissions,
    orderItems = allOrders,
  ) {
    const sessionIds = new Set<string>();
    lifecycleItems.forEach(item => {
      if (lifecycleApiKeyId(item) === deviceId) sessionIds.add(item.sessionId);
    });
    submissionItems.forEach(item => {
      if (item.sourceApiKeyId === deviceId && item.sessionId) sessionIds.add(item.sessionId);
    });
    orderItems.forEach(item => {
      if (orderApiKeyId(item) === deviceId && orderSessionId(item)) sessionIds.add(orderSessionId(item));
    });
    return Array.from(sessionIds);
  }

  const filteredDevices = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return devices;
    return devices.filter(item => `${item.label} ${item.type} ${item.id}`.toLowerCase().includes(keyword));
  }, [devices, search]);

  const devicePageSize = 20;
  const devicePages = Math.max(1, Math.ceil(filteredDevices.length / devicePageSize));
  const pagedDevices = filteredDevices.slice((devicePage - 1) * devicePageSize, devicePage * devicePageSize);

  const deviceSessions = useMemo(() => {
    if (!selectedDevice) return [];
    const ids = new Set(deviceSessionIds(selectedDevice.id));
    return (lifecycles?.items ?? []).filter(item => ids.has(item.sessionId));
  }, [allOrders, allSubmissions, lifecycles, selectedDevice]);

  const deviceSubmissions = useMemo(() => {
    if (!selectedDevice) return [];
    return allSubmissions.filter(item => item.sourceApiKeyId === selectedDevice.id);
  }, [allSubmissions, selectedDevice]);

  const deviceOrders = useMemo(() => {
    if (!selectedDevice) return [];
    return allOrders.filter(item => orderApiKeyId(item) === selectedDevice.id);
  }, [allOrders, selectedDevice]);

  const foodOrderCatalog = useMemo(
    () => miniApps.find(item => item.appKey === 'food_order') ?? null,
    [miniApps],
  );

  const attentionOrderCount = useMemo(
    () => deviceOrders.filter(order => ['warning', 'overdue'].includes(foodOrderSla(order, foodOrderCatalog).state)).length,
    [deviceOrders, foodOrderCatalog],
  );

  const timeline = useMemo<InboxTimelineItem[]>(() => {
    const sessionIds = new Set(deviceSessionIds(selectedDevice?.id ?? ''));
    const rows: InboxTimelineItem[] = [
      ...conversations
        .filter(conversation => sessionIds.has(conversation.sessionId))
        .map(conversation => ({
          id: `conversation:${conversation.id}`,
          type: 'conversation' as const,
          createdAt: conversation.createdAt,
          conversation,
        })),
      ...deviceSubmissions.map(submission => ({
        id: `service:${submission.id}`,
        type: 'service' as const,
        createdAt: submission.submittedAt ?? submission.createdAt,
        submission,
      })),
      ...deviceOrders.map(order => ({
        id: `food_order:${order.id}`,
        type: 'food_order' as const,
        createdAt: order.createdAt,
        order,
      })),
    ];
    return rows.sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  }, [conversations, deviceOrders, deviceSubmissions, selectedDevice]);

  const timelinePageSize = 20;
  const timelinePages = Math.max(1, Math.ceil(timeline.length / timelinePageSize));
  const pagedTimeline = timeline.slice((timelinePage - 1) * timelinePageSize, timelinePage * timelinePageSize);

  const activeServiceCount = deviceSubmissions.filter(item => !['completed', 'cancelled'].includes(item.status)).length;
  const activeOrderCount = deviceOrders.filter(item => !['completed', 'cancelled'].includes(item.status)).length;

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Guest Inbox</h1>
          <p className="mt-1 text-sm text-gray-500">Gom hội thoại, yêu cầu dịch vụ và food-order theo thiết bị/API key đại diện cho khách.</p>
        </div>
        <div className="flex gap-2">
          <select
            value={selectedHotel}
            onChange={event => { setSelectedHotel(event.target.value); setSelectedDevice(null); }}
            className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </select>
          <Input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} className="w-36" />
          <Input type="date" value={toDate} onChange={event => setToDate(event.target.value)} className="w-36" />
          <Button variant="outline" size="sm" onClick={loadInbox}>
            <RefreshCw className="h-4 w-4" /> Lọc
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card><CardContent><p className="text-sm text-gray-500">Thiết bị</p><p className="mt-1 text-2xl font-bold">{devices.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Session của thiết bị</p><p className="mt-1 text-2xl font-bold">{deviceSessions.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Service đang mở</p><p className="mt-1 text-2xl font-bold">{activeServiceCount}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Order đang mở</p><p className="mt-1 text-2xl font-bold">{activeOrderCount}</p><p className="mt-1 text-xs text-red-500">{attentionOrderCount} cần chú ý SLA</p></CardContent></Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[420px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Thiết bị / Guest</CardTitle>
            <div className="relative mt-3">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
              <Input value={search} onChange={event => { setSearch(event.target.value); setDevicePage(1); }} placeholder="Tìm thiết bị, nhãn API key..." className="pl-9" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : !filteredDevices.length ? (
              <Empty message="Chưa có thiết bị phù hợp" />
            ) : (
              <div className="divide-y divide-gray-100">
                {pagedDevices.map(device => {
                  const sessionCount = deviceSessionIds(device.id).length;
                  const serviceCount = allSubmissions.filter(item => item.sourceApiKeyId === device.id).length;
                  const deviceFoodOrders = allOrders.filter(item => orderApiKeyId(item) === device.id);
                  const orderCount = deviceFoodOrders.length;
                  const slaAttentionCount = deviceFoodOrders.filter(order => ['warning', 'overdue'].includes(foodOrderSla(order, foodOrderCatalog).state)).length;
                  return (
                    <button
                      key={device.id}
                      type="button"
                      onClick={() => openDevice(device)}
                      className={`w-full px-5 py-4 text-left hover:bg-gray-50 ${selectedDevice?.id === device.id ? 'bg-indigo-50' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-gray-900">{device.label}</p>
                          <p className="mt-1 text-xs text-gray-500">{device.type} · {device.id}</p>
                          <p className="mt-1 text-xs text-gray-400">Dùng cuối: {device.lastUsedAt ? formatDate(device.lastUsedAt) : '—'}</p>
                        </div>
                        <Badge variant={device.isActive ? 'success' : 'gray'}>{device.isActive ? 'active' : 'inactive'}</Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge variant="gray">{sessionCount} session</Badge>
                        <Badge variant="gray">{serviceCount} service</Badge>
                        <Badge variant="gray">{orderCount} order</Badge>
                        {slaAttentionCount > 0 && <Badge variant="danger">{slaAttentionCount} SLA</Badge>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {filteredDevices.length > devicePageSize && (
              <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
                <Button variant="outline" size="sm" disabled={devicePage <= 1} onClick={() => setDevicePage(page => Math.max(1, page - 1))}>Trước</Button>
                <span className="text-xs text-gray-500">Trang {devicePage}/{devicePages}</span>
                <Button variant="outline" size="sm" disabled={devicePage >= devicePages} onClick={() => setDevicePage(page => Math.min(devicePages, page + 1))}>Sau</Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{selectedDevice ? selectedDevice.label : 'Chi tiết guest/device'}</CardTitle>
          </CardHeader>
          <CardContent>
            {!selectedDevice ? (
              <Empty message="Chọn một thiết bị để xem inbox" />
            ) : detailLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Thiết bị</p>
                    <p className="mt-1 break-all text-sm font-medium text-gray-900">{selectedDevice.label}</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Session</p>
                    <p className="mt-1 text-sm font-medium text-gray-900">{deviceSessions.length}</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Service</p>
                    <p className="mt-1 text-sm font-medium text-gray-900">{deviceSubmissions.length} yêu cầu</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Food order</p>
                    <p className="mt-1 text-sm font-medium text-gray-900">{deviceOrders.length} order</p>
                  </div>
                </div>

                {!!deviceSessions.length && (
                  <div className="rounded-xl border border-gray-200 bg-white p-4">
                    <p className="text-sm font-semibold text-gray-900">Session gần đây</p>
                    <div className="mt-3 space-y-2">
                      {deviceSessions.slice(0, 6).map(session => (
                        <div key={session.id} className="rounded-lg bg-gray-50 p-3">
                          <div className="flex items-center justify-between gap-3">
                            <p className="truncate text-sm font-medium text-gray-900">{firstText(session)}</p>
                            <Badge variant={statusVariant(session.status) as any}>{session.status}</Badge>
                          </div>
                          <p className="mt-1 text-xs text-gray-500">{session.sessionId} · {formatDate(session.lastActivityAt)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <p className="text-sm font-semibold text-gray-900">Luồng hoạt động của thiết bị</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-gray-500">
                      Hiển thị {timeline.length ? (timelinePage - 1) * timelinePageSize + 1 : 0}–{Math.min(timelinePage * timelinePageSize, timeline.length)} / {timeline.length} hoạt động
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" disabled={timelinePage <= 1} onClick={() => setTimelinePage(page => Math.max(1, page - 1))}>Trước</Button>
                      <span className="text-xs text-gray-500">Trang {timelinePage}/{timelinePages}</span>
                      <Button variant="outline" size="sm" disabled={timelinePage >= timelinePages} onClick={() => setTimelinePage(page => Math.min(timelinePages, page + 1))}>Sau</Button>
                    </div>
                  </div>
                  {!timeline.length ? (
                    <Empty message="Chưa có dữ liệu cho thiết bị này" />
                  ) : pagedTimeline.map(item => (
                    <div key={item.id} className="flex gap-3 rounded-xl border border-gray-200 p-4">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                        {item.type === 'conversation' ? <MessageSquare className="h-4 w-4" /> : item.type === 'service' ? <ClipboardList className="h-4 w-4" /> : <ShoppingBag className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-gray-900">
                            {item.type === 'conversation'
                              ? 'Hội thoại'
                              : item.type === 'service'
                                ? pickLocalizedText(item.submission.service?.name) || item.submission.serviceId
                                : orderTitle(item.order)}
                          </p>
                          <span className="text-xs text-gray-400">{formatDate(item.createdAt)}</span>
                          {item.type === 'service' && <Badge variant={statusVariant(item.submission.status) as any}>{item.submission.status}</Badge>}
                          {item.type === 'food_order' && <Badge variant={statusVariant(item.order.status) as any}>{item.order.status}</Badge>}
                          {item.type === 'food_order' && <FoodOrderSlaBadge order={item.order} catalog={foodOrderCatalog} />}
                        </div>

                        {item.type === 'conversation' && (
                          <div className="mt-2 space-y-2 text-sm">
                            <div className="rounded-lg bg-indigo-50 p-3 text-indigo-950"><UserRound className="mr-1 inline h-3.5 w-3.5" />{item.conversation.userText || '—'}</div>
                            <div className="rounded-lg bg-gray-50 p-3 text-gray-800">{item.conversation.botText || '—'}</div>
                          </div>
                        )}

                        {item.type === 'service' && (
                          <div className="mt-2 space-y-2 text-sm text-gray-700">
                            <p>Session: {item.submission.sessionId ?? '—'}</p>
                            {item.submission.internalNote && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{item.submission.internalNote}</p>}
                            <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-xs">{JSON.stringify(item.submission.payload ?? {}, null, 2)}</pre>
                          </div>
                        )}

                        {item.type === 'food_order' && <FoodOrderDetail order={item.order} catalog={foodOrderCatalog} />}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
