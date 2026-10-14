'use client';

import { useEffect, useMemo, useState } from 'react';
import { hotelApi } from '@/api/client';
import type { DepartmentCatalog, LocalizedText, MiniAppCatalog, ServiceCatalog, StatusCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { BookMarked, ChevronDown, ChevronUp, HelpCircle, RefreshCw, Save, Trash2 } from 'lucide-react';

type Tab = 'services' | 'statuses' | 'departments' | 'miniApps';

const EMPTY_SERVICE: Partial<ServiceCatalog> = {
  serviceKey: '',
  name: { vi: '', en: '' },
  description: { vi: '', en: '' },
  icon: '🔗',
  groupKey: 'general',
  enabled: true,
  priority: 0,
  defaultTriggers: [],
  defaultCta: { type: 'form', label: { vi: 'Mở form', en: 'Open form' }, icon: '🔗' },
  defaultFormSchema: [],
  defaultMetadata: {},
  statusDomain: 'service_submission',
  statusWorkflowKey: 'service_submission',
  departmentKey: '',
};

const EMPTY_STATUS: Partial<StatusCatalog> = {
  domain: 'service_submission',
  value: '',
  label: { vi: '', en: '' },
  group: 'active',
  terminal: false,
  priority: 0,
  color: '',
  icon: '',
  metadata: {},
};

const EMPTY_DEPARTMENT: Partial<DepartmentCatalog> = {
  departmentKey: '',
  name: { vi: '', en: '' },
  description: { vi: '', en: '' },
  icon: '👥',
  color: '#4f46e5',
  enabled: true,
  priority: 0,
  metadata: {},
};

const EMPTY_MINI_APP: Partial<MiniAppCatalog> = {
  appKey: '',
  name: { vi: '', en: '' },
  description: { vi: '', en: '' },
  icon: '🧩',
  route: '',
  url: '',
  launchMode: 'iframe',
  allowedOrigins: [],
  groupKey: 'guest_app',
  enabled: true,
  priority: 0,
  triggerKeywords: [],
  routingPriority: 1,
  statusDomain: 'mini_app',
  statusWorkflowKey: '',
  departmentKey: '',
  departmentKeys: [],
  sla: {},
  notificationRules: {},
  permissions: {},
  requiredScopes: {},
  contextSchema: {},
  eventSchema: {},
  inboxMapping: {},
  metadata: {},
};

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function toJson(value: unknown) {
  return JSON.stringify(value ?? {}, null, 2);
}

function parseJson(text: string, fallback: any) {
  try {
    return JSON.parse(text || 'null') ?? fallback;
  } catch {
    throw new Error('JSON không hợp lệ');
  }
}

function LocalizedInputs({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: LocalizedText;
  onChange: (value: Record<string, string>) => void;
}) {
  const current = typeof value === 'object' && value ? value : { vi: typeof value === 'string' ? value : '', en: typeof value === 'string' ? value : '' };
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <Label>{label} VI</Label>
        <Input value={current.vi ?? ''} onChange={e => onChange({ ...current, vi: e.target.value })} />
      </div>
      <div>
        <Label>{label} EN</Label>
        <Input value={current.en ?? ''} onChange={e => onChange({ ...current, en: e.target.value })} />
      </div>
    </div>
  );
}

function Tips({ tab, open, onToggle }: { tab: Tab; open: boolean; onToggle: () => void }) {
  const tips: Record<Tab, Array<{ title: string; body: string }>> = {
    services: [
      { title: 'Department key', body: 'Bộ phận mặc định phụ trách service khi áp vào khách sạn. Có thể override ở từng hotel.' },
      { title: 'Triggers JSON', body: 'Các từ/cụm từ giúp bot nhận ra khách muốn mở dịch vụ.' },
      { title: 'CTA/Form schema', body: 'Cấu hình nút mở form và các field động khách sẽ điền.' },
      { title: 'Metadata/SLA', body: 'Thông tin vận hành như SLA, cảnh báo, quyền hủy, mini-app config.' },
    ],
    statuses: [
      { title: 'Domain', body: 'Nhóm workflow trạng thái, ví dụ service_submission hoặc food_order.' },
      { title: 'Group', body: 'active/ended/error dùng cho filter, activity feed và Staff Inbox.' },
      { title: 'Terminal', body: 'Trạng thái cuối như completed/cancelled. Thanh toán nên là payment status riêng, không trộn với workflow phục vụ.' },
    ],
    departments: [
      { title: 'Department key', body: 'Mã bộ phận chuẩn toàn hệ thống, ví dụ frontdesk, bell, housekeeping.' },
      { title: 'Hotel override', body: 'Khách sạn có thể bật/tắt/đổi tên bộ phận khi áp vào hotel.' },
      { title: 'Staff Inbox', body: 'API key staff và service sẽ dùng department key để lọc việc.' },
    ],
    miniApps: [
      { title: 'Mini app key', body: 'Mã app chuẩn như food_order, spa_booking. Guest Inbox dùng key này để gom cảnh báo.' },
      { title: 'Route/URL', body: 'Đường dẫn mở app nội bộ hoặc URL ngoài. Ví dụ /food-order.' },
      { title: 'SLA/Inbox mapping', body: 'Quy tắc cảnh báo và cách map dữ liệu app vào Guest Inbox theo API key/session.' },
    ],
  };
  return (
    <Card className="border-dashed border-indigo-200 bg-indigo-50/50">
      <button type="button" onClick={onToggle} className="flex w-full items-center justify-between px-5 py-4 text-left">
        <span className="flex items-center gap-3">
          <span className="rounded-full bg-indigo-100 p-2 text-indigo-700"><HelpCircle className="h-4 w-4" /></span>
          <span>
            <span className="block font-semibold text-gray-900">Hướng dẫn cho admin</span>
            <span className="text-sm text-gray-600">{open ? 'Đang hiển thị tips.' : 'Mặc định ẩn để form gọn hơn.'}</span>
          </span>
        </span>
        <span className="flex items-center gap-2 text-sm font-medium text-indigo-700">
          {open ? 'Ẩn hướng dẫn' : 'Hiện hướng dẫn'}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>
      {open && (
        <CardContent className="grid gap-3 border-t border-indigo-100 pt-4 md:grid-cols-3">
          {tips[tab].map(tip => (
            <div key={tip.title} className="rounded-xl border border-indigo-100 bg-white p-3">
              <p className="text-sm font-semibold text-gray-900">{tip.title}</p>
              <p className="mt-1 text-sm text-gray-600">{tip.body}</p>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  );
}

export default function CatalogsPage() {
  const [tab, setTab] = useState<Tab>('services');
  const [services, setServices] = useState<ServiceCatalog[]>([]);
  const [statuses, setStatuses] = useState<StatusCatalog[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [miniApps, setMiniApps] = useState<MiniAppCatalog[]>([]);
  const [serviceDraft, setServiceDraft] = useState<Partial<ServiceCatalog>>(EMPTY_SERVICE);
  const [statusDraft, setStatusDraft] = useState<Partial<StatusCatalog>>(EMPTY_STATUS);
  const [departmentDraft, setDepartmentDraft] = useState<Partial<DepartmentCatalog>>(EMPTY_DEPARTMENT);
  const [miniAppDraft, setMiniAppDraft] = useState<Partial<MiniAppCatalog>>(EMPTY_MINI_APP);
  const [serviceJson, setServiceJson] = useState({ triggers: '[]', cta: '{}', schema: '[]', metadata: '{}' });
  const [statusJson, setStatusJson] = useState('{}');
  const [departmentJson, setDepartmentJson] = useState('{}');
  const [miniAppJson, setMiniAppJson] = useState({ sla: '{}', notifications: '{}', permissions: '{}', requiredScopes: '{}', contextSchema: '{}', eventSchema: '{}', inbox: '{}', metadata: '{}' });
  const [showTips, setShowTips] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const [serviceRes, statusRes, departmentRes, miniAppRes] = await Promise.all([
        hotelApi.listServiceCatalogs(),
        hotelApi.listStatusCatalogs(),
        hotelApi.listDepartmentCatalogs(),
        hotelApi.listMiniAppCatalogs(),
      ]);
      setServices(Array.isArray(serviceRes.data) ? serviceRes.data : []);
      setStatuses(Array.isArray(statusRes.data) ? statusRes.data : []);
      setDepartments(Array.isArray(departmentRes.data) ? departmentRes.data : []);
      setMiniApps(Array.isArray(miniAppRes.data) ? miniAppRes.data : []);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được catalog', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  function editService(item: ServiceCatalog) {
    setServiceDraft(item);
    setServiceJson({
      triggers: toJson(item.defaultTriggers ?? []),
      cta: toJson(item.defaultCta ?? {}),
      schema: toJson(item.defaultFormSchema ?? []),
      metadata: toJson(item.defaultMetadata ?? {}),
    });
  }

  function editStatus(item: StatusCatalog) {
    setStatusDraft(item);
    setStatusJson(toJson(item.metadata ?? {}));
  }

  function editDepartment(item: DepartmentCatalog) {
    setDepartmentDraft(item);
    setDepartmentJson(toJson(item.metadata ?? {}));
  }

  function editMiniApp(item: MiniAppCatalog) {
    setMiniAppDraft(item);
    setMiniAppJson({
      sla: toJson(item.sla ?? {}),
      notifications: toJson(item.notificationRules ?? {}),
      permissions: toJson(item.permissions ?? {}),
      requiredScopes: toJson(item.requiredScopes ?? {}),
      contextSchema: toJson(item.contextSchema ?? {}),
      eventSchema: toJson(item.eventSchema ?? {}),
      inbox: toJson(item.inboxMapping ?? {}),
      metadata: toJson(item.metadata ?? {}),
    });
  }

  async function saveService() {
    setSaving(true);
    try {
      const payload = {
        ...serviceDraft,
        defaultTriggers: parseJson(serviceJson.triggers, []),
        defaultCta: parseJson(serviceJson.cta, {}),
        defaultFormSchema: parseJson(serviceJson.schema, []),
        defaultMetadata: parseJson(serviceJson.metadata, {}),
      };
      if (!payload.serviceKey?.trim()) throw new Error('serviceKey là bắt buộc');
      if ((serviceDraft as ServiceCatalog).id) await hotelApi.updateServiceCatalog((serviceDraft as ServiceCatalog).id, payload);
      else await hotelApi.createServiceCatalog(payload);
      setToast({ msg: 'Đã lưu dịch vụ gốc', type: 'success' });
      await load();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Lỗi lưu dịch vụ gốc', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveStatus() {
    setSaving(true);
    try {
      const payload = { ...statusDraft, metadata: parseJson(statusJson, {}) };
      if (!payload.domain?.trim()) throw new Error('domain là bắt buộc');
      if (!payload.value?.trim()) throw new Error('value là bắt buộc');
      if ((statusDraft as StatusCatalog).id) await hotelApi.updateStatusCatalog((statusDraft as StatusCatalog).id, payload);
      else await hotelApi.createStatusCatalog(payload);
      setToast({ msg: 'Đã lưu trạng thái gốc', type: 'success' });
      await load();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Lỗi lưu trạng thái gốc', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveDepartment() {
    setSaving(true);
    try {
      const payload = { ...departmentDraft, metadata: parseJson(departmentJson, {}) };
      if (!payload.departmentKey?.trim()) throw new Error('departmentKey là bắt buộc');
      if ((departmentDraft as DepartmentCatalog).id) await hotelApi.updateDepartmentCatalog((departmentDraft as DepartmentCatalog).id, payload);
      else await hotelApi.createDepartmentCatalog(payload);
      setToast({ msg: 'Đã lưu bộ phận gốc', type: 'success' });
      await load();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Lỗi lưu bộ phận gốc', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveMiniApp() {
    setSaving(true);
    try {
      const payload = {
        ...miniAppDraft,
        sla: parseJson(miniAppJson.sla, {}),
        notificationRules: parseJson(miniAppJson.notifications, {}),
        permissions: parseJson(miniAppJson.permissions, {}),
        requiredScopes: parseJson(miniAppJson.requiredScopes, {}),
        contextSchema: parseJson(miniAppJson.contextSchema, {}),
        eventSchema: parseJson(miniAppJson.eventSchema, {}),
        inboxMapping: parseJson(miniAppJson.inbox, {}),
        metadata: parseJson(miniAppJson.metadata, {}),
      };
      if (!payload.appKey?.trim()) throw new Error('appKey là bắt buộc');
      if ((miniAppDraft as MiniAppCatalog).id) await hotelApi.updateMiniAppCatalog((miniAppDraft as MiniAppCatalog).id, payload);
      else await hotelApi.createMiniAppCatalog(payload);
      setToast({ msg: 'Đã lưu mini app gốc', type: 'success' });
      await load();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Lỗi lưu mini app gốc', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function remove(kind: Tab, item: any) {
    const label = item.serviceKey ?? item.value ?? item.departmentKey ?? item.appKey;
    if (!window.confirm(`Xóa "${label}"?`)) return;
    if (kind === 'services') await hotelApi.deleteServiceCatalog(item.id);
    if (kind === 'statuses') await hotelApi.deleteStatusCatalog(item.id);
    if (kind === 'departments') await hotelApi.deleteDepartmentCatalog(item.id);
    if (kind === 'miniApps') await hotelApi.deleteMiniAppCatalog(item.id);
    setToast({ msg: 'Đã xóa catalog', type: 'success' });
    await load();
  }

  const statusesByDomain = useMemo(() => statuses.reduce<Record<string, StatusCatalog[]>>((acc, item) => {
    acc[item.domain] = [...(acc[item.domain] ?? []), item];
    return acc;
  }, {}), [statuses]);

  if (loading) return <div className="flex h-96 items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <BookMarked className="h-6 w-6 text-indigo-600" />
            Catalog gốc
          </h1>
          <p className="mt-1 text-gray-500">Quản lý dịch vụ, trạng thái và bộ phận chuẩn dùng chung toàn hệ thống.</p>
        </div>
        <Button type="button" variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Làm mới</Button>
      </div>

      <div className="flex gap-2 rounded-xl bg-gray-100 p-1">
        {[
          { key: 'services' as Tab, label: 'Dịch vụ gốc' },
          { key: 'statuses' as Tab, label: 'Trạng thái gốc' },
          { key: 'departments' as Tab, label: 'Bộ phận gốc' },
          { key: 'miniApps' as Tab, label: 'Mini apps' },
        ].map(item => (
          <button key={item.key} type="button" onClick={() => setTab(item.key)} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === item.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}>
            {item.label}
          </button>
        ))}
      </div>

      <Tips tab={tab} open={showTips} onToggle={() => setShowTips(prev => !prev)} />

      {tab === 'services' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_520px]">
          <CatalogList
            title="Danh sách dịch vụ gốc"
            items={services}
            empty="Chưa có dịch vụ gốc"
            onCreate={() => { setServiceDraft({ ...EMPTY_SERVICE }); setServiceJson({ triggers: '[]', cta: toJson(EMPTY_SERVICE.defaultCta), schema: '[]', metadata: '{}' }); }}
            onEdit={editService}
            onDelete={item => remove('services', item)}
            renderTitle={item => `${item.icon ?? ''} ${pickLocalizedText(item.name) || item.serviceKey}`}
            renderMeta={item => `${item.serviceKey} · ${item.groupKey} · ${item.departmentKey || 'no-department'}`}
          />
          <Card>
            <CardHeader><CardTitle>{(serviceDraft as ServiceCatalog).id ? 'Sửa dịch vụ gốc' : 'Tạo dịch vụ gốc'}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div><Label>serviceKey</Label><Input value={serviceDraft.serviceKey ?? ''} onChange={e => setServiceDraft(prev => ({ ...prev, serviceKey: e.target.value }))} /></div>
                <div><Label>Icon</Label><Input value={serviceDraft.icon ?? ''} onChange={e => setServiceDraft(prev => ({ ...prev, icon: e.target.value }))} /></div>
                <div><Label>Group</Label><Input value={serviceDraft.groupKey ?? ''} onChange={e => setServiceDraft(prev => ({ ...prev, groupKey: e.target.value }))} /></div>
                <div><Label>Priority</Label><Input type="number" value={serviceDraft.priority ?? 0} onChange={e => setServiceDraft(prev => ({ ...prev, priority: Number(e.target.value) }))} /></div>
                <div><Label>Department key</Label><Select value={serviceDraft.departmentKey ?? ''} onChange={e => setServiceDraft(prev => ({ ...prev, departmentKey: e.target.value || undefined }))}><option value="">Chưa gán</option>{departments.map(item => <option key={item.departmentKey} value={item.departmentKey}>{pickLocalizedText(item.name) || item.departmentKey}</option>)}</Select></div>
                <div><Label>Status workflow</Label><Input value={serviceDraft.statusWorkflowKey ?? ''} onChange={e => setServiceDraft(prev => ({ ...prev, statusWorkflowKey: e.target.value }))} /></div>
              </div>
              <LocalizedInputs label="Tên" value={serviceDraft.name} onChange={value => setServiceDraft(prev => ({ ...prev, name: value }))} />
              <LocalizedInputs label="Mô tả" value={serviceDraft.description} onChange={value => setServiceDraft(prev => ({ ...prev, description: value }))} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={serviceDraft.enabled !== false} onChange={e => setServiceDraft(prev => ({ ...prev, enabled: e.target.checked }))} /> Đang bật</label>
              {(['triggers', 'cta', 'schema', 'metadata'] as const).map(key => <JsonBox key={key} label={`${key} JSON`} value={serviceJson[key]} onChange={value => setServiceJson(prev => ({ ...prev, [key]: value }))} />)}
              <Button type="button" loading={saving} onClick={saveService} className="w-full"><Save className="h-4 w-4" /> Lưu dịch vụ gốc</Button>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'statuses' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_460px]">
          <Card>
            <CardHeader><div className="flex items-center justify-between"><CardTitle>Danh sách trạng thái gốc</CardTitle><Button size="sm" onClick={() => { setStatusDraft({ ...EMPTY_STATUS }); setStatusJson('{}'); }}>Tạo mới</Button></div></CardHeader>
            <CardContent>{Object.keys(statusesByDomain).length === 0 ? <Empty message="Chưa có trạng thái gốc" /> : <div className="space-y-5">{Object.entries(statusesByDomain).map(([domain, rows]) => <div key={domain}><h3 className="mb-2 text-sm font-semibold">{domain}</h3><div className="space-y-2">{rows.map(item => <CatalogRow key={item.id} title={pickLocalizedText(item.label) || item.value} meta={`${item.value} · ${item.group} · priority ${item.priority}`} badge={item.terminal ? 'Terminal' : item.group} onEdit={() => editStatus(item)} onDelete={() => remove('statuses', item)} />)}</div></div>)}</div>}</CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{(statusDraft as StatusCatalog).id ? 'Sửa trạng thái gốc' : 'Tạo trạng thái gốc'}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Domain</Label><Input value={statusDraft.domain ?? ''} onChange={e => setStatusDraft(prev => ({ ...prev, domain: e.target.value }))} /></div>
                <div><Label>Value</Label><Input value={statusDraft.value ?? ''} onChange={e => setStatusDraft(prev => ({ ...prev, value: e.target.value }))} /></div>
                <div><Label>Group</Label><Select value={statusDraft.group ?? 'active'} onChange={e => setStatusDraft(prev => ({ ...prev, group: e.target.value }))}><option value="active">active</option><option value="ended">ended</option><option value="error">error</option></Select></div>
                <div><Label>Priority</Label><Input type="number" value={statusDraft.priority ?? 0} onChange={e => setStatusDraft(prev => ({ ...prev, priority: Number(e.target.value) }))} /></div>
                <div><Label>Color</Label><Input value={statusDraft.color ?? ''} onChange={e => setStatusDraft(prev => ({ ...prev, color: e.target.value }))} /></div>
                <div><Label>Icon</Label><Input value={statusDraft.icon ?? ''} onChange={e => setStatusDraft(prev => ({ ...prev, icon: e.target.value }))} /></div>
              </div>
              <LocalizedInputs label="Label" value={statusDraft.label} onChange={value => setStatusDraft(prev => ({ ...prev, label: value }))} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={Boolean(statusDraft.terminal)} onChange={e => setStatusDraft(prev => ({ ...prev, terminal: e.target.checked }))} /> Trạng thái kết thúc</label>
              <JsonBox label="Metadata JSON" value={statusJson} onChange={setStatusJson} />
              <Button type="button" loading={saving} onClick={saveStatus} className="w-full"><Save className="h-4 w-4" /> Lưu trạng thái gốc</Button>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'departments' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_460px]">
          <CatalogList
            title="Danh sách bộ phận gốc"
            items={departments}
            empty="Chưa có bộ phận gốc"
            readOnly
            onCreate={() => { setDepartmentDraft({ ...EMPTY_DEPARTMENT }); setDepartmentJson('{}'); }}
            onEdit={editDepartment}
            onDelete={item => remove('departments', item)}
            renderTitle={item => `${item.icon ?? ''} ${pickLocalizedText(item.name) || item.departmentKey}`}
            renderMeta={item => `${item.departmentKey} · priority ${item.priority}`}
          />
          <Card>
            <CardHeader><CardTitle>{(departmentDraft as DepartmentCatalog).id ? 'Sửa bộ phận gốc' : 'Tạo bộ phận gốc'}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div><Label>departmentKey</Label><Input value={departmentDraft.departmentKey ?? ''} onChange={e => setDepartmentDraft(prev => ({ ...prev, departmentKey: e.target.value }))} /></div>
                <div><Label>Icon</Label><Input value={departmentDraft.icon ?? ''} onChange={e => setDepartmentDraft(prev => ({ ...prev, icon: e.target.value }))} /></div>
                <div><Label>Color</Label><Input value={departmentDraft.color ?? ''} onChange={e => setDepartmentDraft(prev => ({ ...prev, color: e.target.value }))} /></div>
                <div><Label>Priority</Label><Input type="number" value={departmentDraft.priority ?? 0} onChange={e => setDepartmentDraft(prev => ({ ...prev, priority: Number(e.target.value) }))} /></div>
              </div>
              <LocalizedInputs label="Tên" value={departmentDraft.name} onChange={value => setDepartmentDraft(prev => ({ ...prev, name: value }))} />
              <LocalizedInputs label="Mô tả" value={departmentDraft.description} onChange={value => setDepartmentDraft(prev => ({ ...prev, description: value }))} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={departmentDraft.enabled !== false} onChange={e => setDepartmentDraft(prev => ({ ...prev, enabled: e.target.checked }))} /> Đang bật</label>
              <JsonBox label="Metadata JSON" value={departmentJson} onChange={setDepartmentJson} />
              <Button type="button" disabled className="w-full">Chỉ xem tại Admin · Sửa ở Platform App</Button>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'miniApps' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_520px]">
          <CatalogList
            title="Danh sách mini app gốc"
            items={miniApps}
            empty="Chưa có mini app gốc"
            readOnly
            onCreate={() => { setMiniAppDraft({ ...EMPTY_MINI_APP }); setMiniAppJson({ sla: '{}', notifications: '{}', permissions: '{}', requiredScopes: '{}', contextSchema: '{}', eventSchema: '{}', inbox: '{}', metadata: '{}' }); }}
            onEdit={editMiniApp}
            onDelete={item => remove('miniApps', item)}
            renderTitle={item => `${item.icon ?? ''} ${pickLocalizedText(item.name) || item.appKey}`}
            renderMeta={item => `${item.appKey} · ${item.groupKey} · ${item.departmentKey || 'no-department'}`}
          />
          <Card>
            <CardHeader><CardTitle>{(miniAppDraft as MiniAppCatalog).id ? 'Sửa mini app gốc' : 'Tạo mini app gốc'}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div><Label>appKey</Label><Input value={miniAppDraft.appKey ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, appKey: e.target.value }))} /></div>
                <div><Label>Icon</Label><Input value={miniAppDraft.icon ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, icon: e.target.value }))} /></div>
                <div><Label>Route</Label><Input value={miniAppDraft.route ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, route: e.target.value }))} /></div>
                <div><Label>URL app riêng</Label><Input value={miniAppDraft.url ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, url: e.target.value }))} /></div>
                <div><Label>Launch mode</Label><Select value={miniAppDraft.launchMode ?? 'iframe'} onChange={e => setMiniAppDraft(prev => ({ ...prev, launchMode: e.target.value as MiniAppCatalog['launchMode'] }))}><option value="iframe">Iframe</option><option value="micro_frontend">Micro-frontend</option><option value="external">Mở ngoài</option></Select></div>
                <div><Label>Allowed origins</Label><Input value={(miniAppDraft.allowedOrigins ?? []).join(', ')} onChange={e => setMiniAppDraft(prev => ({ ...prev, allowedOrigins: e.target.value.split(/[,\n]/).map(item => item.trim()).filter(Boolean) }))} /></div>
                <div><Label>Group</Label><Input value={miniAppDraft.groupKey ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, groupKey: e.target.value }))} /></div>
                <div><Label>Priority</Label><Input type="number" value={miniAppDraft.priority ?? 0} onChange={e => setMiniAppDraft(prev => ({ ...prev, priority: Number(e.target.value) }))} /></div>
                <div><Label>Trigger keywords</Label><Input value={(miniAppDraft.triggerKeywords ?? []).join(', ')} onChange={e => setMiniAppDraft(prev => ({ ...prev, triggerKeywords: e.target.value.split(/[,\n]/).map(item => item.trim()).filter(Boolean) }))} /></div>
                <div><Label>Routing priority</Label><Input type="number" value={miniAppDraft.routingPriority ?? 1} onChange={e => setMiniAppDraft(prev => ({ ...prev, routingPriority: Number(e.target.value) }))} /></div>
                <div><Label>Department key</Label><Select value={miniAppDraft.departmentKey ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, departmentKey: e.target.value || undefined }))}><option value="">Chưa gán</option>{departments.map(item => <option key={item.departmentKey} value={item.departmentKey}>{pickLocalizedText(item.name) || item.departmentKey}</option>)}</Select></div>
                <div><Label>Status workflow</Label><Input value={miniAppDraft.statusWorkflowKey ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, statusWorkflowKey: e.target.value }))} /></div>
                <div><Label>Status domain</Label><Input value={miniAppDraft.statusDomain ?? ''} onChange={e => setMiniAppDraft(prev => ({ ...prev, statusDomain: e.target.value }))} /></div>
              </div>
              <LocalizedInputs label="Tên" value={miniAppDraft.name} onChange={value => setMiniAppDraft(prev => ({ ...prev, name: value }))} />
              <LocalizedInputs label="Mô tả" value={miniAppDraft.description} onChange={value => setMiniAppDraft(prev => ({ ...prev, description: value }))} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={miniAppDraft.enabled !== false} onChange={e => setMiniAppDraft(prev => ({ ...prev, enabled: e.target.checked }))} /> Đang bật</label>
              {([
                ['sla', 'SLA', 'Quy tắc cảnh báo theo trạng thái, ví dụ submitted/ready/served.'],
                ['notifications', 'Notification rules', 'Quy tắc gửi thông báo và escalation cho mini app.'],
                ['permissions', 'Permissions', 'Scope guest/staff cần có để dùng hoặc xử lý mini app.'],
                ['requiredScopes', 'Required scopes', 'Quyền bắt buộc theo vai trò khi mini app chạy trong tablet/staff/admin.'],
                ['contextSchema', 'Context schema', 'Các dữ liệu tablet truyền vào app như hotelId, apiKeyId, sessionId, roomNumber.'],
                ['eventSchema', 'Event schema', 'Các event mini app gửi về host như submitted, cancelled, payment_required.'],
                ['inbox', 'Inbox mapping', 'Cách Guest Inbox tìm API key, session, status từ dữ liệu mini app.'],
                ['metadata', 'Metadata', 'Thông tin mở rộng tự do cho mini app.'],
              ] as const).map(([key, label, description]) => (
                <KeyValueJsonBox
                  key={key}
                  label={label}
                  description={description}
                  value={miniAppJson[key]}
                  onChange={value => setMiniAppJson(prev => ({ ...prev, [key]: value }))}
                />
              ))}
              <Button type="button" disabled className="w-full">Chỉ xem tại Admin · Sửa ở Platform App</Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function JsonBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <div><Label>{label}</Label><textarea value={value} onChange={e => onChange(e.target.value)} className="mt-1 h-28 w-full rounded-lg border border-gray-300 p-3 font-mono text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500" /></div>;
}

function valueToInput(value: unknown) {
  if (typeof value === 'string') return value;
  return JSON.stringify(value ?? '');
}

function inputToValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (['true', 'false', 'null'].includes(trimmed)) return JSON.parse(trimmed);
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

function rowsFromJson(value: string) {
  const parsed = parseJson(value, {});
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  return Object.entries(parsed).map(([key, rowValue]) => ({ key, value: valueToInput(rowValue) }));
}

function jsonFromRows(rows: Array<{ key: string; value: string }>) {
  const next = rows.reduce<Record<string, any>>((acc, row) => {
    const key = row.key.trim();
    if (!key) return acc;
    acc[key] = inputToValue(row.value);
    return acc;
  }, {});
  return JSON.stringify(next, null, 2);
}

function KeyValueJsonBox({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
}) {
  let rows: Array<{ key: string; value: string }> = [];
  let invalid = false;
  try {
    rows = rowsFromJson(value);
  } catch {
    invalid = true;
  }

  function updateRow(index: number, patch: Partial<{ key: string; value: string }>) {
    const next = rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row);
    onChange(jsonFromRows(next));
  }

  function addRow() {
    onChange(jsonFromRows([...rows, { key: '', value: '' }]));
  }

  function removeRow(index: number) {
    onChange(jsonFromRows(rows.filter((_, rowIndex) => rowIndex !== index)));
  }

  return (
    <div className="rounded-xl border border-gray-200 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Label>{label}</Label>
          <p className="mt-1 text-xs text-gray-500">{description}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={addRow}>Thêm dòng</Button>
      </div>
      {invalid ? (
        <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Cấu hình hiện tại không đọc được. Hãy nhập lại bằng key/value.</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">Chưa có cấu hình.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {rows.map((row, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_36px] gap-2">
              <Input value={row.key} placeholder="key" onChange={e => updateRow(index, { key: e.target.value })} />
              <Input value={row.value} placeholder="value" onChange={e => updateRow(index, { value: e.target.value })} />
              <button type="button" className="rounded-lg p-2 text-red-500 hover:bg-red-50" onClick={() => removeRow(index)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CatalogRow({ title, meta, badge, readOnly, onEdit, onDelete }: { title: string; meta: string; badge?: string; readOnly?: boolean; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={onEdit}>
        <p className="truncate font-medium text-gray-900">{title}</p>
        <p className="mt-0.5 text-xs text-gray-500">{meta}</p>
      </button>
      {badge && <Badge variant="gray">{badge}</Badge>}
      {!readOnly && <button type="button" className="rounded-lg p-2 text-red-500 hover:bg-red-50" onClick={onDelete}><Trash2 className="h-4 w-4" /></button>}
    </div>
  );
}

function CatalogList<T extends { id: string }>({
  title,
  items,
  empty,
  onCreate,
  onEdit,
  onDelete,
  renderTitle,
  renderMeta,
  readOnly = false,
}: {
  title: string;
  items: T[];
  empty: string;
  onCreate: () => void;
  onEdit: (item: T) => void;
  onDelete: (item: T) => void;
  renderTitle: (item: T) => string;
  renderMeta: (item: T) => string;
  readOnly?: boolean;
}) {
  return (
    <Card>
      <CardHeader><div className="flex items-center justify-between"><CardTitle>{title}</CardTitle>{readOnly ? <Badge variant="info">Quản lý ở Platform App</Badge> : <Button type="button" size="sm" onClick={onCreate}>Tạo mới</Button>}</div></CardHeader>
      <CardContent>{items.length === 0 ? <Empty message={empty} /> : <div className="space-y-2">{items.map(item => <CatalogRow key={item.id} title={renderTitle(item)} meta={renderMeta(item)} readOnly={readOnly} onEdit={() => onEdit(item)} onDelete={() => onDelete(item)} />)}</div>}</CardContent>
    </Card>
  );
}
