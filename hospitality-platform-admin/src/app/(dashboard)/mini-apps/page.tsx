'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { platformApi } from '@/api/client';
import type { DepartmentCatalog, MiniAppCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Select, Spinner } from '@/components/ui';

type KeyValueRow = { key: string; value: string };

type MiniAppForm = {
  appKey: string;
  nameVi: string;
  nameEn: string;
  descriptionVi: string;
  descriptionEn: string;
  fallbackTextVi: string;
  fallbackTextEn: string;
  icon: string;
  route: string;
  url: string;
  launchMode: 'iframe' | 'micro_frontend' | 'external';
  openMode: 'modal' | 'full_screen' | 'new_tab' | 'inline';
  supportsIframe: boolean;
  allowedOrigins: string;
  groupKey: string;
  departmentKey: string;
  departmentKeys: string[];
  assignmentMode: 'pool' | 'manual' | 'auto_suggest' | 'auto_assign';
  defaultAssigneeMode: string;
  statusDomain: string;
  statusWorkflowKey: string;
  terminalStatuses: string;
  cancelableStatuses: string;
  paymentStatuses: string;
  priority: number;
  triggerKeywords: string;
  intentKeys: string;
  routingPriority: number;
  enabled: boolean;
  guestScopes: string;
  staffScopes: string;
  adminScopes: string;
  platformScopes: string;
  contextRequired: string;
  contextOptional: string;
  eventNames: string;
  inboxSource: string;
  inboxEntityType: string;
  inboxEntityIdField: string;
  inboxEntityCodeField: string;
  inboxTitleTemplate: string;
  inboxSummaryFields: string;
  inboxTimeField: string;
  inboxAmountField: string;
  inboxPaymentStatusField: string;
  inboxSourceApiKeyPath: string;
  inboxSessionPath: string;
  inboxStatusPath: string;
  paymentEnabled: boolean;
  paymentTargetType: string;
  supportsVietQR: boolean;
  manualFallback: boolean;
  currency: string;
  quickActionLabelVi: string;
  quickActionLabelEn: string;
  ctaLabelVi: string;
  ctaLabelEn: string;
  emptyTextVi: string;
  emptyTextEn: string;
  visibility: string;
  displayOrder: number;
  slaRows: KeyValueRow[];
  notificationRows: KeyValueRow[];
  escalationRows: KeyValueRow[];
  metadataRows: KeyValueRow[];
};

const EMPTY: MiniAppForm = {
  appKey: '',
  nameVi: '',
  nameEn: '',
  descriptionVi: '',
  descriptionEn: '',
  fallbackTextVi: '',
  fallbackTextEn: '',
  icon: '',
  route: '',
  url: '',
  launchMode: 'iframe',
  openMode: 'modal',
  supportsIframe: true,
  allowedOrigins: '',
  groupKey: 'guest_app',
  departmentKey: '',
  departmentKeys: [],
  assignmentMode: 'pool',
  defaultAssigneeMode: 'department_pool',
  statusDomain: 'mini_app',
  statusWorkflowKey: '',
  terminalStatuses: '',
  cancelableStatuses: '',
  paymentStatuses: '',
  priority: 0,
  triggerKeywords: '',
  intentKeys: '',
  routingPriority: 1,
  enabled: true,
  guestScopes: '',
  staffScopes: '',
  adminScopes: '',
  platformScopes: '',
  contextRequired: 'hotelId, sessionId, lang',
  contextOptional: 'roomNumber, tableCode, sourceTabletLabel',
  eventNames: 'miniapp.ready, miniapp.error',
  inboxSource: '',
  inboxEntityType: '',
  inboxEntityIdField: 'id',
  inboxEntityCodeField: '',
  inboxTitleTemplate: '',
  inboxSummaryFields: '',
  inboxTimeField: 'createdAt',
  inboxAmountField: '',
  inboxPaymentStatusField: '',
  inboxSourceApiKeyPath: 'metadata.sourceApiKeyId',
  inboxSessionPath: 'metadata.sessionId',
  inboxStatusPath: 'status',
  paymentEnabled: false,
  paymentTargetType: '',
  supportsVietQR: false,
  manualFallback: true,
  currency: 'VND',
  quickActionLabelVi: '',
  quickActionLabelEn: '',
  ctaLabelVi: '',
  ctaLabelEn: '',
  emptyTextVi: '',
  emptyTextEn: '',
  visibility: 'tablet, staff, admin',
  displayOrder: 0,
  slaRows: [],
  notificationRows: [],
  escalationRows: [],
  metadataRows: [],
};

function pickText(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function localized(value: any, lang: string) {
  if (!value) return '';
  if (typeof value === 'string') return lang === 'vi' ? value : '';
  return value[lang] ?? '';
}

function listText(value?: string[]) {
  return (value ?? []).join(', ');
}

function parseList(value: string) {
  return Array.from(new Set(value.split(/[,\n]/).map(item => item.trim()).filter(Boolean)));
}

function valueToInput(value: unknown) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value ?? '');
}

function inputToValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (['true', 'false', 'null'].includes(trimmed)) return JSON.parse(trimmed);
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return value;
}

function rowsFromObject(value?: Record<string, any>) {
  return Object.entries(value ?? {}).map(([key, rowValue]) => ({ key, value: valueToInput(rowValue) }));
}

function objectFromRows(rows: KeyValueRow[]) {
  return rows.reduce<Record<string, any>>((acc, row) => {
    const key = row.key.trim();
    if (!key) return acc;
    acc[key] = inputToValue(row.value);
    return acc;
  }, {});
}

function hasDepartment(keys: string[], key: string) {
  return keys.includes(key);
}

function toggleDepartment(keys: string[], key: string) {
  return hasDepartment(keys, key) ? keys.filter(item => item !== key) : [...keys, key];
}

export default function PlatformMiniAppsPage() {
  const [rows, setRows] = useState<MiniAppCatalog[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [form, setForm] = useState<MiniAppForm>({ ...EMPTY });
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(true);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const [miniAppRes, departmentRes] = await Promise.all([platformApi.miniApps(), platformApi.departments()]);
      setRows(miniAppRes.data ?? []);
      setDepartments(departmentRes.data ?? []);
    } finally {
      setLoading(false);
    }
  }

  function edit(item: MiniAppCatalog) {
    setEditingId(item.id);
    setFormOpen(true);
    setForm({
      appKey: item.appKey,
      nameVi: localized(item.name, 'vi'),
      nameEn: localized(item.name, 'en'),
      descriptionVi: localized(item.description, 'vi'),
      descriptionEn: localized(item.description, 'en'),
      fallbackTextVi: localized(item.fallbackText, 'vi'),
      fallbackTextEn: localized(item.fallbackText, 'en'),
      icon: item.icon ?? '',
      route: item.route ?? '',
      url: item.url ?? '',
      launchMode: item.launchMode ?? 'iframe',
      openMode: item.openMode ?? 'modal',
      supportsIframe: item.supportsIframe !== false,
      allowedOrigins: listText(item.allowedOrigins),
      groupKey: item.groupKey ?? 'guest_app',
      departmentKey: item.departmentKey ?? '',
      departmentKeys: item.departmentKeys ?? (item.departmentKey ? [item.departmentKey] : []),
      assignmentMode: item.assignmentMode ?? 'pool',
      defaultAssigneeMode: item.defaultAssigneePolicy?.mode ?? 'department_pool',
      statusDomain: item.statusDomain ?? 'mini_app',
      statusWorkflowKey: item.statusWorkflowKey ?? '',
      terminalStatuses: listText(item.terminalStatuses),
      cancelableStatuses: listText(item.cancelableStatuses),
      paymentStatuses: listText(item.paymentStatuses),
      priority: item.priority ?? 0,
      triggerKeywords: listText(item.triggerKeywords),
      intentKeys: listText(item.intentKeys),
      routingPriority: item.routingPriority ?? 1,
      enabled: item.enabled !== false,
      guestScopes: listText(item.requiredScopes?.guest ?? item.permissions?.guestScopes),
      staffScopes: listText(item.requiredScopes?.staff ?? item.permissions?.staffScopes),
      adminScopes: listText(item.requiredScopes?.admin ?? item.permissions?.adminScopes),
      platformScopes: listText(item.requiredScopes?.platform),
      contextRequired: listText(item.contextSchema?.requires ?? item.contextSchema?.required),
      contextOptional: listText(item.contextSchema?.optional),
      eventNames: listText(item.eventSchema?.events),
      inboxSource: item.inboxMapping?.source ?? '',
      inboxEntityType: item.inboxMapping?.entityType ?? '',
      inboxEntityIdField: item.inboxMapping?.entityIdField ?? 'id',
      inboxEntityCodeField: item.inboxMapping?.entityCodeField ?? '',
      inboxTitleTemplate: item.inboxMapping?.titleTemplate ?? '',
      inboxSummaryFields: listText(item.inboxMapping?.summaryFields),
      inboxTimeField: item.inboxMapping?.timeField ?? 'createdAt',
      inboxAmountField: item.inboxMapping?.amountField ?? '',
      inboxPaymentStatusField: item.inboxMapping?.paymentStatusField ?? item.inboxMapping?.paymentStatusPath ?? '',
      inboxSourceApiKeyPath: item.inboxMapping?.sourceApiKeyPath ?? 'metadata.sourceApiKeyId',
      inboxSessionPath: item.inboxMapping?.sessionPath ?? 'metadata.sessionId',
      inboxStatusPath: item.inboxMapping?.statusPath ?? 'status',
      paymentEnabled: Boolean(item.payment?.enabled),
      paymentTargetType: item.payment?.targetType ?? '',
      supportsVietQR: Boolean(item.payment?.supportsVietQR),
      manualFallback: item.payment?.manualFallback !== false,
      currency: item.payment?.currency ?? 'VND',
      quickActionLabelVi: localized(item.ui?.quickActionLabel, 'vi'),
      quickActionLabelEn: localized(item.ui?.quickActionLabel, 'en'),
      ctaLabelVi: localized(item.ui?.ctaLabel, 'vi'),
      ctaLabelEn: localized(item.ui?.ctaLabel, 'en'),
      emptyTextVi: localized(item.ui?.emptyText, 'vi'),
      emptyTextEn: localized(item.ui?.emptyText, 'en'),
      visibility: listText(item.ui?.visibility),
      displayOrder: item.ui?.displayOrder ?? 0,
      slaRows: rowsFromObject(item.sla),
      notificationRows: rowsFromObject(item.notificationRules),
      escalationRows: rowsFromObject(item.escalationRules),
      metadataRows: rowsFromObject(item.metadata),
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const departmentKeys = form.departmentKeys.length ? form.departmentKeys : form.departmentKey ? [form.departmentKey] : [];
    const guestScopes = parseList(form.guestScopes);
    const staffScopes = parseList(form.staffScopes);
    const adminScopes = parseList(form.adminScopes);
    const platformScopes = parseList(form.platformScopes);
    const payload = {
      appKey: form.appKey.trim(),
      name: { vi: form.nameVi, en: form.nameEn },
      description: { vi: form.descriptionVi, en: form.descriptionEn },
      fallbackText: { vi: form.fallbackTextVi, en: form.fallbackTextEn },
      icon: form.icon,
      route: form.route,
      url: form.url,
      launchMode: form.launchMode,
      openMode: form.openMode,
      supportsIframe: form.supportsIframe,
      allowedOrigins: parseList(form.allowedOrigins),
      groupKey: form.groupKey,
      departmentKey: form.departmentKey || departmentKeys[0] || undefined,
      departmentKeys,
      assignmentMode: form.assignmentMode,
      defaultAssigneePolicy: { mode: form.defaultAssigneeMode, departmentKeys },
      statusDomain: form.statusDomain,
      statusWorkflowKey: form.statusWorkflowKey,
      terminalStatuses: parseList(form.terminalStatuses),
      cancelableStatuses: parseList(form.cancelableStatuses),
      paymentStatuses: parseList(form.paymentStatuses),
      priority: Number(form.priority ?? 0),
      triggerKeywords: parseList(form.triggerKeywords),
      intentKeys: parseList(form.intentKeys),
      routingPriority: Number(form.routingPriority ?? 1),
      enabled: form.enabled,
      permissions: {
        guestScopes,
        staffScopes,
        adminScopes,
        platformScopes,
      },
      requiredScopes: {
        guest: guestScopes,
        staff: staffScopes,
        admin: adminScopes,
        platform: platformScopes,
      },
      contextSchema: {
        requires: parseList(form.contextRequired),
        optional: parseList(form.contextOptional),
      },
      eventSchema: {
        events: parseList(form.eventNames),
      },
      inboxMapping: {
        source: form.inboxSource,
        entityType: form.inboxEntityType,
        entityIdField: form.inboxEntityIdField,
        entityCodeField: form.inboxEntityCodeField,
        titleTemplate: form.inboxTitleTemplate,
        summaryFields: parseList(form.inboxSummaryFields),
        timeField: form.inboxTimeField,
        amountField: form.inboxAmountField,
        paymentStatusField: form.inboxPaymentStatusField,
        sourceApiKeyPath: form.inboxSourceApiKeyPath,
        sessionPath: form.inboxSessionPath,
        statusPath: form.inboxStatusPath,
      },
      sla: objectFromRows(form.slaRows),
      notificationRules: objectFromRows(form.notificationRows),
      escalationRules: objectFromRows(form.escalationRows),
      payment: {
        enabled: form.paymentEnabled,
        targetType: form.paymentTargetType,
        supportsVietQR: form.supportsVietQR,
        manualFallback: form.manualFallback,
        currency: form.currency,
      },
      ui: {
        quickActionLabel: { vi: form.quickActionLabelVi, en: form.quickActionLabelEn },
        ctaLabel: { vi: form.ctaLabelVi, en: form.ctaLabelEn },
        emptyText: { vi: form.emptyTextVi, en: form.emptyTextEn },
        visibility: parseList(form.visibility),
        displayOrder: Number(form.displayOrder ?? 0),
      },
      metadata: objectFromRows(form.metadataRows),
    };
    if (editingId) await platformApi.updateMiniApp(editingId, payload);
    else await platformApi.createMiniApp(payload);
    setEditingId('');
    setForm({ ...EMPTY });
    await load();
  }

  async function remove(id: string) {
    await platformApi.deleteMiniApp(id);
    await load();
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-slate-950">Mini App Catalog</h1>
          <p className="mt-2 text-slate-500">Mini-app gốc cấp platform như food-order, spa booking, tour booking.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => setFormOpen(value => !value)}>
          {formOpen ? 'Ẩn form' : editingId ? 'Hiện form sửa' : 'Tạo mini app'}
        </Button>
      </div>

      {formOpen && (
        <Card>
          <CardHeader><CardTitle>{editingId ? 'Sửa mini app' : 'Tạo mini app'}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={save} className="space-y-5">
              <Section title="Thông tin cơ bản" description="Định danh app và nội dung hiển thị cho người dùng.">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="App key"><Input value={form.appKey} onChange={e => setForm({ ...form, appKey: e.target.value })} placeholder="spa_booking" required /></Field>
                  <Field label="Tên VI"><Input value={form.nameVi} onChange={e => setForm({ ...form, nameVi: e.target.value })} placeholder="Đặt Spa" required /></Field>
                  <Field label="Tên EN"><Input value={form.nameEn} onChange={e => setForm({ ...form, nameEn: e.target.value })} placeholder="Spa Booking" /></Field>
                  <Field label="Mô tả VI"><Input value={form.descriptionVi} onChange={e => setForm({ ...form, descriptionVi: e.target.value })} /></Field>
                  <Field label="Mô tả EN"><Input value={form.descriptionEn} onChange={e => setForm({ ...form, descriptionEn: e.target.value })} /></Field>
                  <Field label="Icon"><Input value={form.icon} onChange={e => setForm({ ...form, icon: e.target.value })} placeholder="🧖 hoặc spa" /></Field>
                  <Field label="Group key"><Input value={form.groupKey} onChange={e => setForm({ ...form, groupKey: e.target.value })} placeholder="guest_service" /></Field>
                  <Field label="Priority"><Input type="number" value={form.priority} onChange={e => setForm({ ...form, priority: Number(e.target.value) })} /></Field>
                  <label className="flex items-end gap-2 pb-2 text-sm text-slate-600"><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /> Đang bật</label>
                </div>
              </Section>

              <Section title="Cách mở app" description="Host sẽ dùng phần này để mở iframe, micro-frontend hoặc tab ngoài.">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="URL app riêng"><Input value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} placeholder="http://localhost:5180" /></Field>
                  <Field label="Route nội bộ"><Input value={form.route} onChange={e => setForm({ ...form, route: e.target.value })} placeholder="/spa-booking nếu có" /></Field>
                  <Field label="Allowed origins"><Input value={form.allowedOrigins} onChange={e => setForm({ ...form, allowedOrigins: e.target.value })} placeholder="http://localhost:5180" /></Field>
                  <Field label="Launch mode">
                    <Select value={form.launchMode} onChange={e => setForm({ ...form, launchMode: e.target.value as MiniAppForm['launchMode'] })}>
                      <option value="iframe">Iframe</option>
                      <option value="micro_frontend">Micro-frontend</option>
                      <option value="external">Mở ngoài</option>
                    </Select>
                  </Field>
                  <Field label="Open mode">
                    <Select value={form.openMode} onChange={e => setForm({ ...form, openMode: e.target.value as MiniAppForm['openMode'] })}>
                      <option value="modal">Modal</option>
                      <option value="full_screen">Toàn màn hình</option>
                      <option value="new_tab">Tab mới</option>
                      <option value="inline">Inline</option>
                    </Select>
                  </Field>
                  <label className="flex items-end gap-2 pb-2 text-sm text-slate-600"><input type="checkbox" checked={form.supportsIframe} onChange={e => setForm({ ...form, supportsIframe: e.target.checked })} /> Hỗ trợ iframe</label>
                </div>
              </Section>

              <Section title="Trigger và routing" description="Từ khóa nên là cụm rõ nghĩa, tránh từ quá rộng như menu/món/ăn.">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Trigger keywords"><Input value={form.triggerKeywords} onChange={e => setForm({ ...form, triggerKeywords: e.target.value })} placeholder="đặt spa, massage, book spa" /></Field>
                  <Field label="Intent keys"><Input value={form.intentKeys} onChange={e => setForm({ ...form, intentKeys: e.target.value })} placeholder="spa_booking" /></Field>
                  <Field label="Routing priority"><Input type="number" value={form.routingPriority} onChange={e => setForm({ ...form, routingPriority: Number(e.target.value) })} /></Field>
                  <Field label="Fallback VI"><Input value={form.fallbackTextVi} onChange={e => setForm({ ...form, fallbackTextVi: e.target.value })} /></Field>
                  <Field label="Fallback EN"><Input value={form.fallbackTextEn} onChange={e => setForm({ ...form, fallbackTextEn: e.target.value })} /></Field>
                </div>
              </Section>

              <Section title="Bộ phận và workflow" description="Trạng thái lấy theo Status Catalog domain, FE không nên hardcode trạng thái kế tiếp.">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Department chính">
                    <Select value={form.departmentKey} onChange={e => setForm({ ...form, departmentKey: e.target.value })}>
                      <option value="">Chưa gán department</option>
                      {departments.map(item => <option key={item.departmentKey} value={item.departmentKey}>{pickText(item.name) || item.departmentKey}</option>)}
                    </Select>
                  </Field>
                  <Field label="Assignment mode">
                    <Select value={form.assignmentMode} onChange={e => setForm({ ...form, assignmentMode: e.target.value as MiniAppForm['assignmentMode'] })}>
                      <option value="pool">Pool bộ phận</option>
                      <option value="manual">Gán tay</option>
                      <option value="auto_suggest">Gợi ý tự động</option>
                      <option value="auto_assign">Tự gán</option>
                    </Select>
                  </Field>
                  <Field label="Policy mặc định"><Input value={form.defaultAssigneeMode} onChange={e => setForm({ ...form, defaultAssigneeMode: e.target.value })} placeholder="department_pool" /></Field>
                  <Field label="Status domain"><Input value={form.statusDomain} onChange={e => setForm({ ...form, statusDomain: e.target.value })} placeholder="spa_booking" /></Field>
                  <Field label="Workflow key"><Input value={form.statusWorkflowKey} onChange={e => setForm({ ...form, statusWorkflowKey: e.target.value })} placeholder="spa_booking" /></Field>
                  <Field label="Terminal statuses"><Input value={form.terminalStatuses} onChange={e => setForm({ ...form, terminalStatuses: e.target.value })} placeholder="completed, cancelled" /></Field>
                  <Field label="Cancelable statuses"><Input value={form.cancelableStatuses} onChange={e => setForm({ ...form, cancelableStatuses: e.target.value })} placeholder="submitted" /></Field>
                  <Field label="Payment statuses"><Input value={form.paymentStatuses} onChange={e => setForm({ ...form, paymentStatuses: e.target.value })} placeholder="unpaid, paid, refunded" /></Field>
                </div>
                <div className="mt-3 rounded-xl bg-slate-50 p-3">
                  <p className="mb-2 text-sm font-medium text-slate-700">Bộ phận có thể xử lý</p>
                  <div className="flex flex-wrap gap-2">
                    {departments.map(item => (
                      <label key={item.departmentKey} className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm">
                        <input
                          type="checkbox"
                          checked={hasDepartment(form.departmentKeys, item.departmentKey)}
                          onChange={() => setForm({ ...form, departmentKeys: toggleDepartment(form.departmentKeys, item.departmentKey) })}
                        />
                        {pickText(item.name) || item.departmentKey}
                      </label>
                    ))}
                  </div>
                </div>
              </Section>

              <Section title="Quyền và context" description="Nhập scope và context bằng danh sách cách nhau bởi dấu phẩy hoặc xuống dòng.">
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Guest scopes"><Input value={form.guestScopes} onChange={e => setForm({ ...form, guestScopes: e.target.value })} placeholder="miniapp:spa_booking:create, miniapp:spa_booking:read" /></Field>
                  <Field label="Staff scopes"><Input value={form.staffScopes} onChange={e => setForm({ ...form, staffScopes: e.target.value })} placeholder="miniapp:spa_booking:read, miniapp:spa_booking:status:update" /></Field>
                  <Field label="Admin scopes"><Input value={form.adminScopes} onChange={e => setForm({ ...form, adminScopes: e.target.value })} placeholder="miniapp:spa_booking:manage" /></Field>
                  <Field label="Platform scopes"><Input value={form.platformScopes} onChange={e => setForm({ ...form, platformScopes: e.target.value })} /></Field>
                  <Field label="Context bắt buộc"><Input value={form.contextRequired} onChange={e => setForm({ ...form, contextRequired: e.target.value })} /></Field>
                  <Field label="Context optional"><Input value={form.contextOptional} onChange={e => setForm({ ...form, contextOptional: e.target.value })} /></Field>
                  <Field label="Event names"><Input value={form.eventNames} onChange={e => setForm({ ...form, eventNames: e.target.value })} placeholder="miniapp.ready, miniapp.error, spa_booking.submitted" /></Field>
                </div>
              </Section>

              <Section title="Activity / Inbox mapping" description="Cách dữ liệu app hiện trong tablet, guest-inbox, staff-inbox và report.">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Nguồn dữ liệu"><Input value={form.inboxSource} onChange={e => setForm({ ...form, inboxSource: e.target.value })} placeholder="spa_bookings" /></Field>
                  <Field label="Entity type"><Input value={form.inboxEntityType} onChange={e => setForm({ ...form, inboxEntityType: e.target.value })} placeholder="miniapp:spa_booking" /></Field>
                  <Field label="ID field"><Input value={form.inboxEntityIdField} onChange={e => setForm({ ...form, inboxEntityIdField: e.target.value })} /></Field>
                  <Field label="Code field"><Input value={form.inboxEntityCodeField} onChange={e => setForm({ ...form, inboxEntityCodeField: e.target.value })} placeholder="bookingCode" /></Field>
                  <Field label="Title template"><Input value={form.inboxTitleTemplate} onChange={e => setForm({ ...form, inboxTitleTemplate: e.target.value })} placeholder="Đặt Spa {{bookingCode}}" /></Field>
                  <Field label="Summary fields"><Input value={form.inboxSummaryFields} onChange={e => setForm({ ...form, inboxSummaryFields: e.target.value })} placeholder="packageName, preferredTime, roomNumber" /></Field>
                  <Field label="Time field"><Input value={form.inboxTimeField} onChange={e => setForm({ ...form, inboxTimeField: e.target.value })} /></Field>
                  <Field label="Amount field"><Input value={form.inboxAmountField} onChange={e => setForm({ ...form, inboxAmountField: e.target.value })} /></Field>
                  <Field label="Payment status field"><Input value={form.inboxPaymentStatusField} onChange={e => setForm({ ...form, inboxPaymentStatusField: e.target.value })} /></Field>
                  <Field label="API key path"><Input value={form.inboxSourceApiKeyPath} onChange={e => setForm({ ...form, inboxSourceApiKeyPath: e.target.value })} /></Field>
                  <Field label="Session path"><Input value={form.inboxSessionPath} onChange={e => setForm({ ...form, inboxSessionPath: e.target.value })} /></Field>
                  <Field label="Status path"><Input value={form.inboxStatusPath} onChange={e => setForm({ ...form, inboxStatusPath: e.target.value })} /></Field>
                </div>
              </Section>

              <Section title="SLA, notification, escalation" description="Nhập key/value đơn giản. Value có thể là số, true/false hoặc chuỗi.">
                <div className="grid gap-3 lg:grid-cols-3">
                  <KeyValueRows label="SLA" rows={form.slaRows} onChange={rows => setForm({ ...form, slaRows: rows })} />
                  <KeyValueRows label="Notification rules" rows={form.notificationRows} onChange={rows => setForm({ ...form, notificationRows: rows })} />
                  <KeyValueRows label="Escalation rules" rows={form.escalationRows} onChange={rows => setForm({ ...form, escalationRows: rows })} />
                </div>
              </Section>

              <Section title="Thanh toán và UI" description="VietQR chỉ là lựa chọn, có thể bật/tắt theo app và hotel settings.">
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="flex items-end gap-2 pb-2 text-sm text-slate-600"><input type="checkbox" checked={form.paymentEnabled} onChange={e => setForm({ ...form, paymentEnabled: e.target.checked })} /> Có thanh toán</label>
                  <label className="flex items-end gap-2 pb-2 text-sm text-slate-600"><input type="checkbox" checked={form.supportsVietQR} onChange={e => setForm({ ...form, supportsVietQR: e.target.checked })} /> Hỗ trợ VietQR</label>
                  <label className="flex items-end gap-2 pb-2 text-sm text-slate-600"><input type="checkbox" checked={form.manualFallback} onChange={e => setForm({ ...form, manualFallback: e.target.checked })} /> Cho xác nhận tay</label>
                  <Field label="Payment target type"><Input value={form.paymentTargetType} onChange={e => setForm({ ...form, paymentTargetType: e.target.value })} placeholder="spa_booking" /></Field>
                  <Field label="Currency"><Input value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} /></Field>
                  <Field label="Display order"><Input type="number" value={form.displayOrder} onChange={e => setForm({ ...form, displayOrder: Number(e.target.value) })} /></Field>
                  <Field label="Quick label VI"><Input value={form.quickActionLabelVi} onChange={e => setForm({ ...form, quickActionLabelVi: e.target.value })} /></Field>
                  <Field label="Quick label EN"><Input value={form.quickActionLabelEn} onChange={e => setForm({ ...form, quickActionLabelEn: e.target.value })} /></Field>
                  <Field label="CTA VI"><Input value={form.ctaLabelVi} onChange={e => setForm({ ...form, ctaLabelVi: e.target.value })} /></Field>
                  <Field label="CTA EN"><Input value={form.ctaLabelEn} onChange={e => setForm({ ...form, ctaLabelEn: e.target.value })} /></Field>
                  <Field label="Empty text VI"><Input value={form.emptyTextVi} onChange={e => setForm({ ...form, emptyTextVi: e.target.value })} /></Field>
                  <Field label="Empty text EN"><Input value={form.emptyTextEn} onChange={e => setForm({ ...form, emptyTextEn: e.target.value })} /></Field>
                  <Field label="Visibility"><Input value={form.visibility} onChange={e => setForm({ ...form, visibility: e.target.value })} placeholder="tablet, staff, admin" /></Field>
                </div>
              </Section>

              <Section title="Metadata" description="Thông tin phụ dạng key/value, chỉ dùng khi field chuẩn chưa đáp ứng.">
                <KeyValueRows label="Metadata" rows={form.metadataRows} onChange={rows => setForm({ ...form, metadataRows: rows })} />
              </Section>

              <div className="flex gap-2">
                <Button type="submit">{editingId ? 'Lưu thay đổi' : 'Tạo mini app'}</Button>
                {editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setForm({ ...EMPTY }); }}>Hủy</Button>}
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map(item => (
          <Card key={item.id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-950">{item.icon} {pickText(item.name)}</p>
                  <p className="text-sm text-slate-500">{item.appKey} · {item.groupKey} · {item.departmentKey || 'no department'}</p>
                  <p className="mt-2 text-sm text-slate-600">{pickText(item.description)}</p>
                  <p className="mt-2 text-xs text-slate-500">{item.url || item.route || 'Chưa cấu hình đường dẫn'}</p>
                  <p className="mt-1 text-xs text-slate-500">Trigger: {(item.triggerKeywords ?? []).join(', ') || 'Chưa cấu hình'} · route priority: {item.routingPriority ?? 1}</p>
                  <p className="mt-1 text-xs text-slate-500">Mở: {item.launchMode ?? 'iframe'} / {item.openMode ?? 'modal'} · Quyền: {item.requiredScopes?.guest?.length ?? 0} guest scopes</p>
                </div>
                <Badge variant={item.enabled ? 'success' : 'gray'}>{item.enabled ? 'enabled' : 'disabled'}</Badge>
              </div>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => edit(item)}>Sửa</Button>
                <Button size="sm" variant="outline" onClick={() => remove(item.id)}>Xóa</Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <div className="mb-4">
        <p className="font-semibold text-slate-950">{title}</p>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function KeyValueRows({
  label,
  rows,
  onChange,
}: {
  label: string;
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
}) {
  function updateRow(index: number, patch: Partial<KeyValueRow>) {
    onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  }

  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, { key: '', value: '' }])}>Thêm dòng</Button>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-500">Chưa có cấu hình.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {rows.map((row, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_36px] gap-2">
              <Input value={row.key} placeholder="key" onChange={e => updateRow(index, { key: e.target.value })} />
              <Input value={row.value} placeholder="value" onChange={e => updateRow(index, { value: e.target.value })} />
              <button type="button" className="rounded-lg text-red-500 hover:bg-red-50" onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
