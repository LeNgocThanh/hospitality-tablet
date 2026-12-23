'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { hotelApi, notificationApi, type AppNotification, type NotificationRule } from '@/api/client';
import type { Hotel } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { Archive, Bell, CheckCheck, Edit, ExternalLink, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { formatDate } from '@/lib/utils';

function priorityVariant(priority: AppNotification['priority']) {
  if (priority === 'urgent') return 'danger';
  if (priority === 'high') return 'warning';
  if (priority === 'low') return 'gray';
  return 'info';
}

function statusVariant(status: AppNotification['status']) {
  if (status === 'unread') return 'warning';
  if (status === 'read') return 'success';
  return 'gray';
}

const eventOptions = [
  'service.submitted',
  'service.cancelled',
  'service.status.acknowledged',
  'service.status.processing',
  'service.status.completed',
  'service.status.cancelled',
  'service.escalation.unassigned',
  'service.escalation.unacknowledged',
  'service.escalation.service_due',
  'service.escalation.service_overdue',
  'food_order.submitted',
  'food_order.cancelled',
  'food_order.status.accepted',
  'food_order.status.preparing',
  'food_order.status.ready',
  'food_order.status.served',
  'food_order.status.completed',
  'food_order.status.submitted',
  'food_order.status.cancelled',
  'food_order.payment.paid',
  'food_order.payment.unpaid',
  'dining_payment.received',
  'dining_payment.needs_review',
  'dining_payment.refunded',
  'dining_table.idle',
  'laundry_order.submitted',
  'laundry_order.cancelled',
  'laundry_order.status_changed',
  'laundry_order.payment.paid',
  'laundry_order.payment.partial',
  'laundry_order.payment.room_charged',
  'laundry_order.payment.needs_review',
  'laundry_order.payment.refund_due',
  'laundry_order.payment.refunded',
  'laundry_order.payment.voided',
  'laundry_order.pickup_overdue',
  'laundry_order.overdue',
  'laundry_order.revised',
  'laundry_order.revision_pending',
  'laundry_order.revision_accepted',
  'laundry_order.revision_rejected',
  'laundry_order.guest_confirm_overdue',
  'laundry_order.incident_reported',
  'laundry_order.incident_resolved',
];

const emptyRuleForm = {
  id: '',
  name: '',
  enabled: true,
  priority: 100,
  eventType: 'service.submitted',
  sourceType: 'service_submission',
  status: '',
  paymentStatus: '',
  serviceKey: '',
  departmentKey: '',
  targetType: 'department',
  targetDepartmentKey: '',
  targetUserId: '',
  title: '',
  body: '',
};

function ruleToForm(rule: NotificationRule) {
  const target = rule.targets?.[0] ?? {};
  return {
    ...emptyRuleForm,
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    priority: rule.priority,
    eventType: rule.conditions?.eventType ?? rule.conditions?.eventTypes?.[0] ?? emptyRuleForm.eventType,
    sourceType: rule.conditions?.sourceType ?? emptyRuleForm.sourceType,
    status: rule.conditions?.status ?? '',
    paymentStatus: rule.conditions?.paymentStatus ?? '',
    serviceKey: rule.conditions?.serviceKey ?? '',
    departmentKey: rule.conditions?.departmentKey ?? '',
    targetType: target.type ?? emptyRuleForm.targetType,
    targetDepartmentKey: target.departmentKey ?? '',
    targetUserId: target.userId ?? '',
    title: rule.template?.title ?? '',
    body: rule.template?.body ?? '',
  };
}

function compactObject(input: Record<string, any>) {
  return Object.entries(input).reduce((acc, [key, value]) => {
    if (value === undefined || value === null || value === '') return acc;
    acc[key] = value;
    return acc;
  }, {} as Record<string, any>);
}

export default function NotificationsPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelId, setHotelId] = useState('');
  const [status, setStatus] = useState<'unread' | 'read' | 'archived' | 'all'>('unread');
  const [items, setItems] = useState<AppNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [tab, setTab] = useState<'inbox' | 'rules'>('inbox');
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [ruleForm, setRuleForm] = useState(emptyRuleForm);
  const [savingRule, setSavingRule] = useState(false);
  const [canManageRules, setCanManageRules] = useState(true);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { init(); }, []);
  useEffect(() => { if (hotelId) loadNotifications(); }, [hotelId, status]);
  useEffect(() => { if (hotelId) loadRules(); }, [hotelId]);

  async function init() {
    setLoading(true);
    try {
      const res = await hotelApi.list();
      const rows = Array.isArray(res.data) ? res.data : [];
      setHotels(rows);
      setHotelId(current => current || rows[0]?.slug || '');
      if (!rows[0]?.slug) setLoading(false);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được khách sạn', type: 'error' });
      setLoading(false);
    }
  }

  async function loadNotifications() {
    if (!hotelId) return;
    setLoading(true);
    try {
      const res = await notificationApi.list({ hotelId, status, limit: 80 });
      setItems(res.data.items ?? []);
      setTotal(res.data.total ?? 0);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được notification', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadRules() {
    if (!hotelId) return;
    try {
      const res = await notificationApi.rules(hotelId);
      setRules(res.data ?? []);
      setCanManageRules(true);
    } catch (error: any) {
      if (error.response?.status === 403) {
        setCanManageRules(false);
        setRules([]);
        return;
      }
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được notification rules', type: 'error' });
    }
  }

  function rulePayload() {
    const target = ruleForm.targetType === 'user'
      ? { type: 'user', userId: ruleForm.targetUserId }
      : ruleForm.targetType === 'hotel'
        ? { type: 'hotel' }
        : { type: 'department', departmentKey: ruleForm.targetDepartmentKey || ruleForm.departmentKey || 'all' };
    return {
      hotelId,
      name: ruleForm.name,
      enabled: ruleForm.enabled,
      priority: Number(ruleForm.priority || 100),
      conditions: compactObject({
        eventType: ruleForm.eventType,
        sourceType: ruleForm.sourceType,
        status: ruleForm.status,
        paymentStatus: ruleForm.paymentStatus,
        serviceKey: ruleForm.serviceKey,
        departmentKey: ruleForm.departmentKey,
      }),
      targets: [target],
      channels: ['app'],
      template: compactObject({
        title: ruleForm.title,
        body: ruleForm.body,
      }),
    };
  }

  async function saveRule() {
    if (!ruleForm.name.trim()) {
      setToast({ msg: 'Vui lòng nhập tên rule', type: 'error' });
      return;
    }
    setSavingRule(true);
    try {
      if (ruleForm.id) await notificationApi.updateRule(ruleForm.id, rulePayload());
      else await notificationApi.createRule(rulePayload());
      setToast({ msg: 'Đã lưu notification rule', type: 'success' });
      setRuleForm(emptyRuleForm);
      setShowRuleForm(false);
      await loadRules();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không lưu được notification rule', type: 'error' });
    } finally {
      setSavingRule(false);
    }
  }

  function editRule(rule: NotificationRule) {
    setRuleForm(ruleToForm(rule));
    setShowRuleForm(true);
  }

  async function deleteRule(rule: NotificationRule) {
    if (!confirm(`Xóa rule "${rule.name}"?`)) return;
    setUpdatingId(rule.id);
    try {
      await notificationApi.deleteRule(rule.id);
      setToast({ msg: 'Đã xóa notification rule', type: 'success' });
      await loadRules();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không xóa được notification rule', type: 'error' });
    } finally {
      setUpdatingId(null);
    }
  }

  async function markRead(item: AppNotification) {
    setUpdatingId(item.id);
    try {
      await notificationApi.markRead(item.id);
      await loadNotifications();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không cập nhật được notification', type: 'error' });
    } finally {
      setUpdatingId(null);
    }
  }

  async function archive(item: AppNotification) {
    setUpdatingId(item.id);
    try {
      await notificationApi.archive(item.id);
      await loadNotifications();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không lưu trữ được notification', type: 'error' });
    } finally {
      setUpdatingId(null);
    }
  }

  async function markAllRead() {
    setUpdatingId('all');
    try {
      const res = await notificationApi.markAllRead(hotelId);
      setToast({ msg: `Đã đánh dấu ${res.data.updated} notification là đã đọc`, type: 'success' });
      await loadNotifications();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không cập nhật được notification', type: 'error' });
    } finally {
      setUpdatingId(null);
    }
  }

  const unreadCount = useMemo(() => items.filter(item => item.status === 'unread').length, [items]);

  return (
    <div className="space-y-6 p-8">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <Bell className="h-6 w-6 text-indigo-600" />
            Notifications
          </h1>
          <p className="mt-1 text-sm text-gray-500">Inbox thông báo nội bộ cho cá nhân, bộ phận và khách sạn.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={hotelId} onChange={event => setHotelId(event.target.value)} className="w-56">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Select value={status} onChange={event => setStatus(event.target.value as any)} className="w-36">
            <option value="unread">Chưa đọc</option>
            <option value="read">Đã đọc</option>
            <option value="archived">Đã lưu trữ</option>
            <option value="all">Tất cả</option>
          </Select>
          <Button variant="outline" onClick={loadNotifications} disabled={!hotelId}>
            <RefreshCw className="h-4 w-4" /> Làm mới
          </Button>
          <Button onClick={markAllRead} loading={updatingId === 'all'} disabled={!hotelId || !unreadCount}>
            <CheckCheck className="h-4 w-4" /> Đọc tất cả
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2">
        <Button variant={tab === 'inbox' ? 'default' : 'ghost'} onClick={() => setTab('inbox')}>
          <Bell className="h-4 w-4" /> Inbox
        </Button>
        <Button variant={tab === 'rules' ? 'default' : 'ghost'} onClick={() => setTab('rules')} disabled={!canManageRules}>
          <Settings2 className="h-4 w-4" /> Rules
        </Button>
        {!canManageRules && <p className="px-2 py-2 text-sm text-gray-500">Tài khoản chưa có quyền quản lý notification rules.</p>}
      </div>

      {tab === 'inbox' ? (
      <>
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardContent><p className="text-sm text-gray-500">Tổng theo bộ lọc</p><p className="mt-1 text-2xl font-bold">{total}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Chưa đọc trong trang</p><p className="mt-1 text-2xl font-bold text-amber-600">{unreadCount}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Khẩn cấp</p><p className="mt-1 text-2xl font-bold text-red-600">{items.filter(item => item.priority === 'urgent').length}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Danh sách notification</CardTitle></CardHeader>
        <CardContent>
          {loading ? <div className="flex justify-center py-16"><Spinner /></div> : !items.length ? <Empty message="Không có notification phù hợp" /> : (
            <div className="space-y-3">
              {items.map(item => (
                <div key={item.id} className={`rounded-xl border p-4 ${item.status === 'unread' ? 'border-amber-200 bg-amber-50/40' : 'border-gray-200 bg-white'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-gray-900">{item.title}</p>
                        <Badge variant={statusVariant(item.status) as any}>{item.status}</Badge>
                        <Badge variant={priorityVariant(item.priority) as any}>{item.priority}</Badge>
                        {item.departmentKey && <Badge variant="gray">{item.departmentKey}</Badge>}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{item.body}</p>
                      <p className="mt-2 text-xs text-gray-400">
                        {formatDate(item.createdAt)} · {item.eventType}
                        {item.sourceType ? ` · ${item.sourceType}:${item.sourceId ?? '—'}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {item.actionUrl && (
                        <Link href={item.actionUrl}>
                          <Button variant="outline" size="sm"><ExternalLink className="h-4 w-4" /> Mở</Button>
                        </Link>
                      )}
                      {item.status === 'unread' && (
                        <Button size="sm" onClick={() => markRead(item)} loading={updatingId === item.id}>
                          <CheckCheck className="h-4 w-4" /> Đã đọc
                        </Button>
                      )}
                      {item.status !== 'archived' && (
                        <Button variant="outline" size="sm" onClick={() => archive(item)} loading={updatingId === item.id}>
                          <Archive className="h-4 w-4" /> Lưu trữ
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      </>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Notification rules</CardTitle>
              <p className="mt-1 text-sm text-gray-500">Tạo rule theo event, status, department hoặc user để điều hướng thông báo linh hoạt.</p>
            </div>
            <Button onClick={() => { setRuleForm(emptyRuleForm); setShowRuleForm(true); }}>
              <Plus className="h-4 w-4" /> Tạo rule
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {showRuleForm && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <Label>Tên rule</Label>
                    <Input value={ruleForm.name} onChange={event => setRuleForm({ ...ruleForm, name: event.target.value })} placeholder="VD: Báo lễ tân khi có yêu cầu mới" />
                  </div>
                  <div>
                    <Label>Event</Label>
                    <Select value={ruleForm.eventType} onChange={event => setRuleForm({ ...ruleForm, eventType: event.target.value })}>
                      {eventOptions.map(event => <option key={event} value={event}>{event}</option>)}
                    </Select>
                  </div>
                  <div>
                    <Label>Source</Label>
                    <Select value={ruleForm.sourceType} onChange={event => setRuleForm({ ...ruleForm, sourceType: event.target.value })}>
                      <option value="service_submission">Service submission</option>
                      <option value="food_order">Food order</option>
                      <option value="laundry_order">Laundry order</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Status</Label>
                    <Input value={ruleForm.status} onChange={event => setRuleForm({ ...ruleForm, status: event.target.value })} placeholder="submitted, processing, completed..." />
                  </div>
                  <div>
                    <Label>Payment status</Label>
                    <Input value={ruleForm.paymentStatus} onChange={event => setRuleForm({ ...ruleForm, paymentStatus: event.target.value })} placeholder="paid, unpaid..." />
                  </div>
                  <div>
                    <Label>Service key</Label>
                    <Input value={ruleForm.serviceKey} onChange={event => setRuleForm({ ...ruleForm, serviceKey: event.target.value })} placeholder="housekeeping_request..." />
                  </div>
                  <div>
                    <Label>Department điều kiện</Label>
                    <Input value={ruleForm.departmentKey} onChange={event => setRuleForm({ ...ruleForm, departmentKey: event.target.value })} placeholder="frontdesk, housekeeping..." />
                  </div>
                  <div>
                    <Label>Gửi tới</Label>
                    <Select value={ruleForm.targetType} onChange={event => setRuleForm({ ...ruleForm, targetType: event.target.value })}>
                      <option value="department">Department</option>
                      <option value="user">User cụ thể</option>
                      <option value="hotel">Toàn khách sạn</option>
                    </Select>
                  </div>
                  {ruleForm.targetType === 'department' && (
                    <div>
                      <Label>Department nhận</Label>
                      <Input value={ruleForm.targetDepartmentKey} onChange={event => setRuleForm({ ...ruleForm, targetDepartmentKey: event.target.value })} placeholder="Để trống sẽ dùng department điều kiện/all" />
                    </div>
                  )}
                  {ruleForm.targetType === 'user' && (
                    <div>
                      <Label>User ID nhận</Label>
                      <Input value={ruleForm.targetUserId} onChange={event => setRuleForm({ ...ruleForm, targetUserId: event.target.value })} placeholder="UUID user" />
                    </div>
                  )}
                  <div>
                    <Label>Priority</Label>
                    <Input type="number" value={ruleForm.priority} onChange={event => setRuleForm({ ...ruleForm, priority: Number(event.target.value) })} />
                  </div>
                  <label className="flex items-center gap-2 pt-6 text-sm text-gray-700">
                    <input type="checkbox" checked={ruleForm.enabled} onChange={event => setRuleForm({ ...ruleForm, enabled: event.target.checked })} />
                    Đang bật rule
                  </label>
                </div>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div>
                    <Label>Template title</Label>
                    <Input value={ruleForm.title} onChange={event => setRuleForm({ ...ruleForm, title: event.target.value })} placeholder="Có thể dùng {{eventType}}, {{status}}, {{serviceKey}}" />
                  </div>
                  <div>
                    <Label>Template body</Label>
                    <Input value={ruleForm.body} onChange={event => setRuleForm({ ...ruleForm, body: event.target.value })} placeholder="Để trống sẽ dùng nội dung mặc định" />
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={() => { setShowRuleForm(false); setRuleForm(emptyRuleForm); }}>Hủy</Button>
                  <Button onClick={saveRule} loading={savingRule}>Lưu rule</Button>
                </div>
              </div>
            )}

            {!rules.length ? <Empty message="Chưa có notification rule riêng" /> : (
              <div className="space-y-3">
                {rules.map(rule => (
                  <div key={rule.id} className="rounded-xl border border-gray-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-gray-900">{rule.name}</p>
                          <Badge variant={rule.enabled ? 'success' : 'gray'}>{rule.enabled ? 'enabled' : 'disabled'}</Badge>
                          <Badge variant="info">priority {rule.priority}</Badge>
                        </div>
                        <p className="mt-2 text-sm text-gray-600">
                          Event: {rule.conditions?.eventType ?? rule.conditions?.eventTypes?.join(', ') ?? 'any'} · Source: {rule.conditions?.sourceType ?? 'any'}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {Object.entries(rule.conditions ?? {}).map(([key, value]) => (
                            <Badge key={key} variant="gray">{key}: {Array.isArray(value) ? value.join(', ') : String(value)}</Badge>
                          ))}
                          {(rule.targets ?? []).map((target, index) => (
                            <Badge key={`${target.type}-${index}`} variant="warning">
                              to {target.type}: {target.userId ?? target.departmentKey ?? 'hotel'}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => editRule(rule)}><Edit className="h-4 w-4" /> Sửa</Button>
                        <Button variant="destructive" size="sm" onClick={() => deleteRule(rule)} loading={updatingId === rule.id}><Trash2 className="h-4 w-4" /> Xóa</Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
