'use client';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { hotelApi, apiKeyApi } from '@/api/client';
import type { Hotel, ApiKey, LiveApiRule, ServiceRegistry, ServiceCatalog, HotelDepartment, LocalizedText } from '@/types';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Label, Badge, Empty, Spinner, Toast,
} from '@/components/ui';
import { Key, Settings, Copy, Trash2, Plus, ArrowLeft, HelpCircle, Eye, Edit3, X, Save } from 'lucide-react';
import { ConfigBlocksEditor, type ConfigBlock } from '@/components/hotels/ConfigBlocksEditor';
import { LiveApiRegistryEditor } from '@/components/hotels/LiveApiRegistryEditor';
import { ServiceRegistryEditor } from '@/components/hotels/ServiceRegistryEditor';
import { NotificationWorkflowEditor } from '@/components/hotels/NotificationWorkflowEditor';
import { formatDate } from '@/lib/utils';

type Tab = 'api-keys' | 'settings' | 'services' | 'service-submissions';

const TIMEZONES = ['Asia/Ho_Chi_Minh', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Seoul', 'UTC'] as const;
const WEATHER_LOCATIONS = ['Ho Chi Minh City', 'Hanoi', 'Da Nang', 'Nha Trang', 'Hue', 'Phu Quoc', 'Can Tho', 'Vung Tau', 'Hai Phong'] as const;
type FxRow = { pair: string; rate: string };
type LiveApiDraft = LiveApiRule;
type ApiKeyType = 'tablet' | 'staff_device' | 'integration' | 'readonly';
type StaffDepartment = string;
type ApiKeyContextForm = {
  locationType: '' | 'room' | 'table' | 'lobby' | 'public';
  roomNumber: string;
  tableCode: string;
  displayLabel: string;
};

const API_KEY_TYPE_OPTIONS: Array<{ value: ApiKeyType; label: string; description: string }> = [
  { value: 'tablet', label: 'Tablet khách', description: 'Chat và gửi form dịch vụ từ tablet của khách.' },
  { value: 'staff_device', label: 'Thiết bị nhân viên', description: 'Xem và cập nhật trạng thái dịch vụ.' },
  { value: 'integration', label: 'Integration', description: 'Dùng cho CRM/PMS/automation nội bộ.' },
  { value: 'readonly', label: 'Chỉ đọc', description: 'Chỉ xem dữ liệu, không thao tác.' },
];

const API_KEY_SCOPE_OPTIONS = [
  { value: 'chat:write', label: 'Chat với bot', description: 'Cho phép gửi text/voice chat.' },
  { value: 'service:submit', label: 'Gửi form dịch vụ', description: 'Cho phép tạo service submission.' },
  { value: 'service:read', label: 'Xem đăng ký dịch vụ', description: 'Cho phép đọc submissions qua API.' },
  { value: 'service:assign', label: 'Gán xử lý dịch vụ', description: 'Cho phép gán yêu cầu cho user hoặc bộ phận.' },
  { value: 'service:status:update', label: 'Đổi trạng thái dịch vụ', description: 'Cho phép cập nhật workflow status.' },
  { value: 'miniapp:food_order:create', label: 'Khách đặt món', description: 'Cho phép tablet/guest tạo food order.' },
  { value: 'miniapp:food_order:read', label: 'Xem order nhà hàng', description: 'Cho phép tablet/guest xem lại order hoặc staff đọc food orders qua Staff Inbox.' },
  { value: 'miniapp:food_order:status:update', label: 'Đổi trạng thái order', description: 'Cho phép cập nhật trạng thái food order.' },
  { value: 'miniapp:food_order:payment:update', label: 'Cập nhật thanh toán order', description: 'Cho phép cập nhật trạng thái thanh toán food order.' },
  { value: 'miniapp:laundry:create', label: 'Khách đặt giặt là', description: 'Cho phép tablet/guest tạo laundry order.' },
  { value: 'miniapp:laundry:read', label: 'Xem order giặt là', description: 'Cho phép tablet/guest xem lại laundry order hoặc staff đọc yêu cầu giặt là.' },
  { value: 'miniapp:laundry:status:update', label: 'Đổi trạng thái giặt là', description: 'Cho phép cập nhật trạng thái laundry order.' },
  { value: 'miniapp:laundry:payment:update', label: 'Cập nhật thanh toán giặt là', description: 'Cho phép cập nhật trạng thái thanh toán bill giặt là.' },
  { value: 'miniapp:transport:create', label: 'Khách đặt xe', description: 'Cho phép tablet/guest tạo yêu cầu đặt xe/đưa đón.' },
  { value: 'miniapp:transport:read', label: 'Xem yêu cầu đặt xe', description: 'Cho phép tablet/guest xem lại yêu cầu hoặc staff đọc yêu cầu đặt xe.' },
  { value: 'miniapp:transport:status:update', label: 'Đổi trạng thái đặt xe', description: 'Cho phép cập nhật trạng thái yêu cầu đặt xe.' },
  { value: 'miniapp:transport:payment:update', label: 'Cập nhật thanh toán đặt xe', description: 'Cho phép cập nhật trạng thái thanh toán transport.' },
] as const;

const DEFAULT_SCOPES_BY_KEY_TYPE: Record<ApiKeyType, string[]> = {
  tablet: ['chat:write', 'service:submit', 'miniapp:food_order:create', 'miniapp:food_order:read', 'miniapp:laundry:create', 'miniapp:laundry:read', 'miniapp:transport:create', 'miniapp:transport:read', 'miniapp:maintenance:create', 'miniapp:maintenance:read'],
  staff_device: ['service:read', 'service:assign', 'service:status:update', 'miniapp:food_order:read', 'miniapp:food_order:status:update', 'miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update', 'miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update', 'miniapp:maintenance:read', 'miniapp:maintenance:status:update'],
  integration: ['service:read', 'service:submit', 'service:assign', 'service:status:update', 'miniapp:food_order:read', 'miniapp:food_order:status:update', 'miniapp:food_order:payment:update', 'miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update', 'miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update', 'miniapp:maintenance:read', 'miniapp:maintenance:status:update'],
  readonly: ['service:read'],
};

const FALLBACK_DEPARTMENT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Tất cả bộ phận' },
  { value: 'frontdesk', label: 'Lễ tân' },
];

const API_KEY_LOCATION_OPTIONS: Array<{ value: ApiKeyContextForm['locationType']; label: string }> = [
  { value: '', label: 'Không gán vị trí' },
  { value: 'room', label: 'Phòng' },
  { value: 'table', label: 'Bàn' },
  { value: 'lobby', label: 'Khu vực chung' },
  { value: 'public', label: 'Public kiosk' },
];

const ROUTING_PRIORITY_OPTIONS = [
  { key: 'mini_app', label: 'Mini-apps', description: 'Mở app nhỏ như đặt món, spa, tour khi match keyword.' },
  { key: 'service', label: 'Service form', description: 'Mở form dịch vụ theo trigger của service registry.' },
  { key: 'scenario', label: 'Scenarios', description: 'Chạy kịch bản quảng cáo/CTA khi match trigger.' },
  { key: 'live_api', label: 'Live APIs', description: 'Dữ liệu sống như thời tiết, thời gian, tỷ giá, menu.' },
  { key: 'rag', label: 'RAG / LLM', description: 'Tri thức khách sạn và fallback LLM.' },
] as const;

const DEFAULT_ROUTING_PRIORITIES: Record<string, number> = {
  mini_app: 1,
  service: 2,
  scenario: 3,
  live_api: 4,
  rag: 9,
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

function emptyApiKeyContext(): ApiKeyContextForm {
  return { locationType: '', roomNumber: '', tableCode: '', displayLabel: '' };
}

function normalizeApiKeyContext(context?: ApiKey['context']): ApiKeyContextForm {
  return {
    locationType: context?.locationType ?? '',
    roomNumber: context?.roomNumber ?? '',
    tableCode: context?.tableCode ?? '',
    displayLabel: context?.displayLabel ?? '',
  };
}

function apiKeyContextPayload(context: ApiKeyContextForm) {
  return {
    locationType: context.locationType || undefined,
    roomNumber: context.roomNumber.trim() || undefined,
    tableCode: context.tableCode.trim() || undefined,
    displayLabel: context.displayLabel.trim() || undefined,
  };
}

function pickLocalizedText(value: string | Record<string, string> | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function localizedTextHasPrimaryLang(value: LocalizedText | undefined) {
  if (!value) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return Boolean((value.vi ?? '').trim() || (value.en ?? '').trim());
}

function validateServiceLocalizedContent(services: ServiceRegistry[]) {
  for (const service of services) {
    if (!localizedTextHasPrimaryLang(service.name)) {
      return `Dịch vụ "${service.serviceKey || service.id}" cần có ít nhất tiếng Việt hoặc tiếng Anh ở phần Tên dịch vụ.`;
    }

    if (service.cta?.label && !localizedTextHasPrimaryLang(service.cta.label as LocalizedText)) {
      return `Dịch vụ "${service.serviceKey || service.id}" cần có tiếng Việt hoặc tiếng Anh ở CTA label.`;
    }

    for (const field of service.formSchema ?? []) {
      if (!localizedTextHasPrimaryLang(field.label)) {
        return `Field "${field.key}" của dịch vụ "${service.serviceKey || service.id}" cần có tiếng Việt hoặc tiếng Anh ở Label.`;
      }

      for (const option of (field.options ?? []) as Array<{ label?: LocalizedText } | string>) {
        if (typeof option === 'string') continue;
        if (option.label && !localizedTextHasPrimaryLang(option.label)) {
          return `Option của field "${field.key}" cần có tiếng Việt hoặc tiếng Anh ở Label.`;
        }
      }
    }
  }

  return '';
}

function departmentOptionsFromHotel(departments: HotelDepartment[]) {
  const seen = new Set(['all']);
  const rows = departments
    .filter(item => item.enabled && item.departmentKey !== 'all')
    .map(item => ({
      value: item.departmentKey,
      label: `${item.icon ? `${item.icon} ` : ''}${pickLocalizedText(item.name) || item.departmentKey}`,
    }))
    .filter(item => {
      if (seen.has(item.value)) return false;
      seen.add(item.value);
      return true;
    });
  return rows.length ? [{ value: 'all', label: 'Tất cả bộ phận' }, ...rows] : FALLBACK_DEPARTMENT_OPTIONS;
}

function vietqrWebhookUrl(scope: 'restaurant' | 'laundry', hotelId: string) {
  return `${API_BASE_URL}/v1/vietqr/${scope}/webhook/${encodeURIComponent(hotelId)}`;
}


export default function HotelDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();

  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [viewApiKey, setViewApiKey] = useState<ApiKey | null>(null);
  const [editApiKey, setEditApiKey] = useState<ApiKey | null>(null);
  const [editApiKeyForm, setEditApiKeyForm] = useState<{ label: string; type: ApiKeyType; scopes: string[]; department: StaffDepartment; context: ApiKeyContextForm }>({ label: '', type: 'tablet', scopes: [], department: 'all', context: emptyApiKeyContext() });
  const [savingApiKey, setSavingApiKey] = useState(false);
  const [tab, setTab] = useState<Tab>('api-keys');
  const [loading, setLoading] = useState(true);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyType, setNewKeyType] = useState<ApiKeyType>('tablet');
  const [newKeyDepartment, setNewKeyDepartment] = useState<StaffDepartment>('all');
  const [newKeyContext, setNewKeyContext] = useState<ApiKeyContextForm>(emptyApiKeyContext());
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [fxRows, setFxRows] = useState<FxRow[]>([{ pair: 'USD_VND', rate: '' }]);
  const [configBlocks, setConfigBlocks] = useState<ConfigBlock[]>([
    { name: 'Dịch vụ', items: [{ key: 'service_name', value: 'Spa' }, { key: 'service_hours', value: '09:00-21:00' }] },
  ]);
  const [services, setServices] = useState<ServiceRegistry[]>([]);
  const [serviceCatalogs, setServiceCatalogs] = useState<ServiceCatalog[]>([]);
  const [hotelDepartments, setHotelDepartments] = useState<HotelDepartment[]>([]);
  const [savingServiceId, setSavingServiceId] = useState<string | null>(null);
  const [serviceSubmissions, setServiceSubmissions] = useState<any[]>([]);
  const [submissionServiceId, setSubmissionServiceId] = useState('');
  const [liveApis, setLiveApis] = useState<LiveApiDraft[]>([
    { id: 'weather-live', name: 'Weather Live', kind: 'weather', enabled: true, priority: 1, source: 'live_api', provider: 'open-meteo', fallbackTo: ['weather-config', 'weather-fixed'], noDataMessage: 'Không có dữ liệu thời tiết' },
    { id: 'weather-config', name: 'Weather Config', kind: 'weather', enabled: true, priority: 2, source: 'hotel_config', fallbackTo: ['weather-fixed'] },
    { id: 'weather-fixed', name: 'Weather Fixed', kind: 'weather', enabled: true, priority: 3, source: 'fixed', defaultValue: 'Trời đẹp, nắng nhẹ', noDataMessage: 'Không đủ dữ liệu thời tiết' },
    { id: 'fx-live', name: 'FX Live', kind: 'fx_rate', enabled: true, priority: 1, source: 'live_api', provider: 'open-er-api', fallbackTo: ['fx-config', 'fx-fixed'], noDataMessage: 'Không có dữ liệu tỷ giá' },
    { id: 'fx-config', name: 'FX Config', kind: 'fx_rate', enabled: true, priority: 2, source: 'hotel_config', fallbackTo: ['fx-fixed'] },
    { id: 'fx-fixed', name: 'FX Fixed', kind: 'fx_rate', enabled: true, priority: 3, source: 'fixed', defaultValue: '25500', noDataMessage: 'Không đủ dữ liệu tỷ giá' },
  ]);
  const departmentOptions = departmentOptionsFromHotel(hotelDepartments);
  const currentHotelId = hotel?.slug ?? slug;
  const restaurantWebhookUrl = vietqrWebhookUrl('restaurant', currentHotelId);
  const laundryWebhookUrl = vietqrWebhookUrl('laundry', currentHotelId);

  useEffect(() => { load(); }, [slug]);

  async function load() {
    try {
      const [h, k] = await Promise.all([hotelApi.get(slug), apiKeyApi.list(slug)]);
      setHotel(h.data);
      setApiKeys(k.data);
      const nextSettings = h.data.settings ?? {};
      setSettings(nextSettings);
      const fxRates = nextSettings.fxRates ?? {};
      const rows = Object.entries(fxRates).map(([pair, rate]) => ({ pair, rate: String(rate) }));
      setFxRows(rows.length > 0 ? rows : [{ pair: 'USD_VND', rate: '' }]);
      const blocks = Array.isArray(nextSettings.customConfigBlocks) ? nextSettings.customConfigBlocks : [];
      setConfigBlocks(blocks.length > 0 ? blocks : [{ name: 'Dịch vụ', items: [{ key: 'service_name', value: 'Spa' }, { key: 'service_hours', value: '09:00-21:00' }] }]);
      const liveRes = await hotelApi.listLiveApis(slug);
      const live = Array.isArray(liveRes.data) ? liveRes.data : [];
      setLiveApis(live.length > 0 ? live : [
        { id: 'weather-live', name: 'Weather Live', kind: 'weather', enabled: true, priority: 1, source: 'live_api', provider: 'open-meteo', fallbackTo: ['weather-config', 'weather-fixed'], noDataMessage: 'Không có dữ liệu thời tiết' },
        { id: 'weather-config', name: 'Weather Config', kind: 'weather', enabled: true, priority: 2, source: 'hotel_config', fallbackTo: ['weather-fixed'] },
        { id: 'weather-fixed', name: 'Weather Fixed', kind: 'weather', enabled: true, priority: 3, source: 'fixed', defaultValue: 'Trời đẹp, nắng nhẹ', noDataMessage: 'Không đủ dữ liệu thời tiết' },
        { id: 'fx-live', name: 'FX Live', kind: 'fx_rate', enabled: true, priority: 1, source: 'live_api', provider: 'open-er-api', fallbackTo: ['fx-config', 'fx-fixed'], noDataMessage: 'Không có dữ liệu tỷ giá' },
        { id: 'fx-config', name: 'FX Config', kind: 'fx_rate', enabled: true, priority: 2, source: 'hotel_config', fallbackTo: ['fx-fixed'] },
        { id: 'fx-fixed', name: 'FX Fixed', kind: 'fx_rate', enabled: true, priority: 3, source: 'fixed', defaultValue: '25500', noDataMessage: 'Không đủ dữ liệu tỷ giá' },
      ]);
      const servicesRes = await hotelApi.listServices(slug);
      setServices(Array.isArray(servicesRes.data) ? servicesRes.data : []);
      const catalogsRes = await hotelApi.listServiceCatalogs();
      setServiceCatalogs(Array.isArray(catalogsRes.data) ? catalogsRes.data : []);
      const departmentsRes = await hotelApi.listHotelDepartments(slug);
      setHotelDepartments(Array.isArray(departmentsRes.data) ? departmentsRes.data : []);
      const submissionsRes = await hotelApi.serviceSubmissions(slug);
      setServiceSubmissions(Array.isArray(submissionsRes.data) ? submissionsRes.data : []);
    } catch {
      router.push('/hotels');
    } finally {
      setLoading(false);
    }
  }

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    if (!newKeyLabel.trim()) return;
    setCreating(true);
    try {
      await apiKeyApi.create(slug, newKeyLabel, newKeyType, undefined, newKeyDepartment, apiKeyContextPayload(newKeyContext));
      setToast({ msg: 'Tạo API key thành công', type: 'success' });
      setNewKeyLabel('');
      setNewKeyType('tablet');
      setNewKeyDepartment('all');
      setNewKeyContext(emptyApiKeyContext());
      const k = await apiKeyApi.list(slug);
      setApiKeys(k.data);
    } catch {
      setToast({ msg: 'Lỗi tạo API key', type: 'error' });
    } finally {
      setCreating(false);
    }
  }

  async function revokeKey(id: string) {
    if (!confirm('Thu hồi API key này?')) return;
    try {
      await apiKeyApi.revoke(id);
      setApiKeys(prev => prev.map(k => k.id === id ? { ...k, isActive: false } : k));
      setToast({ msg: 'Đã thu hồi API key', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi thu hồi', type: 'error' });
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const fxRates = fxRows.reduce<Record<string, number>>((acc, row) => {
      const pair = row.pair.trim().toUpperCase();
      const rate = Number.parseFloat(row.rate);
      if (pair && Number.isFinite(rate) && rate > 0) acc[pair] = rate;
      return acc;
    }, {});
    const customConfigBlocks = configBlocks
      .map(block => ({
        name: block.name.trim(),
        items: block.items.filter(item => item.key.trim()).map(item => ({ key: item.key.trim(), value: item.value })),
      }))
      .filter(block => block.name);
    setSaving(true);
    try {
      await hotelApi.updateSettings(slug, { ...settings, fxRates, customConfigBlocks });
      await hotelApi.replaceLiveApis(slug, [...liveApis].sort((a, b) => a.priority - b.priority));
      setToast({ msg: 'Lưu cài đặt thành công', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu cài đặt', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  function copyText(text: string, message: string) {
    navigator.clipboard.writeText(text);
    setToast({ msg: message, type: 'success' });
  }

  function copyKey(key: string) {
    copyText(key, 'Đã sao chép API key');
  }

  function openEditApiKey(key: ApiKey) {
    const type = (key.type ?? 'tablet') as ApiKeyType;
    setEditApiKey(key);
    setEditApiKeyForm({
      label: key.label,
      type,
      scopes: key.scopes?.length ? key.scopes : DEFAULT_SCOPES_BY_KEY_TYPE[type],
      department: (key.department ?? 'all') as StaffDepartment,
      context: normalizeApiKeyContext(key.context),
    });
  }

  function setEditApiKeyType(type: ApiKeyType) {
    setEditApiKeyForm(form => ({
      ...form,
      type,
      scopes: DEFAULT_SCOPES_BY_KEY_TYPE[type],
      department: type === 'staff_device' ? (form.department === 'all' ? 'frontdesk' : form.department) : form.department,
    }));
  }

  function toggleEditApiKeyScope(scope: string) {
    setEditApiKeyForm(form => ({
      ...form,
      scopes: form.scopes.includes(scope)
        ? form.scopes.filter(item => item !== scope)
        : [...form.scopes, scope],
    }));
  }

  async function saveApiKeyEdit() {
    if (!editApiKey) return;
    setSavingApiKey(true);
    try {
      const res = await apiKeyApi.update(editApiKey.id, {
        label: editApiKeyForm.label.trim(),
        type: editApiKeyForm.type,
        scopes: editApiKeyForm.scopes,
        department: editApiKeyForm.department,
        context: apiKeyContextPayload(editApiKeyForm.context),
      });
      setApiKeys(prev => prev.map(item => item.id === editApiKey.id ? res.data : item));
      setEditApiKey(null);
      setToast({ msg: 'Đã cập nhật API key', type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Lỗi cập nhật API key: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSavingApiKey(false);
    }
  }

  async function saveSingleService(service: ServiceRegistry, index: number) {
    const validationError = validateServiceLocalizedContent([service]);
    if (validationError) {
      setToast({ msg: validationError, type: 'error' });
      return;
    }

    setSavingServiceId(service.id);
    try {
      const response = service.id.startsWith('service-')
        ? await hotelApi.createService(slug, service)
        : await hotelApi.updateService(slug, service.id, service);

      const stored = response.data as ServiceRegistry;
      setServices(prev => prev.map((item, itemIndex) => itemIndex === index ? stored : item));
      setToast({ msg: `Đã lưu dịch vụ "${pickLocalizedText(stored.name) || stored.serviceKey}"`, type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu dịch vụ', type: 'error' });
    } finally {
      setSavingServiceId(null);
    }
  }

  async function deleteSingleService(service: ServiceRegistry, index: number) {
    const serviceName = pickLocalizedText(service.name) || service.serviceKey;
    if (!window.confirm(`Xóa dịch vụ "${serviceName}" khỏi khách sạn này?`)) return;

    setSavingServiceId(service.id);
    try {
      await hotelApi.deleteService(slug, service.id);
      setServices(prev => prev.filter((_, itemIndex) => itemIndex !== index));
      setToast({ msg: `Đã xóa dịch vụ "${serviceName}"`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Lỗi xóa dịch vụ: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSavingServiceId(null);
    }
  }

  function FieldHint({ text }: { text: string }) {
    return (
      <div className="flex items-start gap-2 text-xs text-gray-400">
        <HelpCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>{text}</span>
      </div>
    );
  }

  function moveLiveApi(ruleIndex: number, direction: -1 | 1) {
    setLiveApis(prev => {
      const next = [...prev];
      const target = ruleIndex + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[ruleIndex], next[target]] = [next[target], next[ruleIndex]];
      return next.map((item, index) => ({ ...item, priority: index + 1 }));
    });
  }

  if (loading) return <div className="flex items-center justify-center h-64"><Spinner /></div>;
  if (!hotel) return null;

  return (
    <div className="p-8">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={() => router.push('/hotels')}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{hotel.name}</h1>
          <p className="text-gray-400 text-sm font-mono">{hotel.slug}</p>
        </div>
        <Badge variant={hotel.isActive ? 'success' : 'gray'} className="ml-2">
          {hotel.isActive ? 'Hoạt động' : 'Tắt'}
        </Badge>
      </div>

      <div className="flex gap-1 mb-6 bg-gray-100 p-1 rounded-lg w-fit">
        {([['api-keys', 'API Keys', Key], ['settings', 'Cài đặt', Settings], ['services', 'Dịch vụ', Plus]] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              tab === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Icon className="w-4 h-4" />{label}
          </button>
        ))}
      </div>

      {tab === 'api-keys' && (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Tạo API key mới</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={createKey} className="space-y-3">
                <div className="flex gap-3">
                  <Input
                    value={newKeyLabel}
                    onChange={e => setNewKeyLabel(e.target.value)}
                    placeholder='VD: "Tablet sảnh tầng 1"'
                    className="flex-1"
                  />
                  <select
                    value={newKeyType}
                    onChange={e => {
                      const type = e.target.value as ApiKeyType;
                      setNewKeyType(type);
                      if (type === 'staff_device' && newKeyDepartment === 'all') setNewKeyDepartment('frontdesk');
                    }}
                    className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {API_KEY_TYPE_OPTIONS.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <select
                    value={newKeyDepartment}
                    onChange={e => setNewKeyDepartment(e.target.value as StaffDepartment)}
                    className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {departmentOptions.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <Button type="submit" loading={creating}>
                    <Plus className="w-4 h-4" /> Tạo key
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3 md:grid-cols-4">
                  <select
                    value={newKeyContext.locationType}
                    onChange={e => setNewKeyContext(form => ({ ...form, locationType: e.target.value as ApiKeyContextForm['locationType'] }))}
                    className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {API_KEY_LOCATION_OPTIONS.map(option => (
                      <option key={option.value || 'none'} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <Input value={newKeyContext.roomNumber} onChange={e => setNewKeyContext(form => ({ ...form, roomNumber: e.target.value }))} placeholder="Số phòng" />
                  <Input value={newKeyContext.tableCode} onChange={e => setNewKeyContext(form => ({ ...form, tableCode: e.target.value }))} placeholder="Mã bàn" />
                  <Input value={newKeyContext.displayLabel} onChange={e => setNewKeyContext(form => ({ ...form, displayLabel: e.target.value }))} placeholder="Tên hiển thị" />
                  <p className="md:col-span-4 text-xs text-gray-500">Ngữ cảnh phòng/bàn chỉ tự điền cho tablet và mini app; Guest Stay sẽ làm sau.</p>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Danh sách API keys ({apiKeys.length})</CardTitle></CardHeader>
            <CardContent className="p-0">
              {apiKeys.length === 0 ? <Empty message="Chưa có API key" /> : (
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b border-gray-100">
                    <tr>
                      {['Nhãn', 'API Key', 'Loại', 'Bộ phận', 'Quyền', 'Trạng thái', 'Lần dùng cuối', 'Số lần dùng', ''].map(h => (
                        <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {apiKeys.map(k => (
                      <tr key={k.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-medium text-gray-900">{k.label}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <code className="text-xs bg-gray-100 px-2 py-1 rounded text-gray-600 max-w-[180px] truncate">{k.key}</code>
                            <button onClick={() => copyKey(k.key)} className="text-gray-400 hover:text-gray-600">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={k.type === 'staff_device' ? 'info' : k.type === 'integration' ? 'warning' : k.type === 'readonly' ? 'gray' : 'success'}>
                            {k.type === 'staff_device' ? 'Nhân viên' : k.type === 'integration' ? 'Integration' : k.type === 'readonly' ? 'Chỉ đọc' : 'Tablet'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-600">
                          {departmentOptions.find(option => option.value === (k.department ?? 'all'))?.label ?? k.department ?? 'all'}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-500 max-w-[220px]">
                          <div className="flex flex-wrap gap-1">
                            {(k.scopes ?? []).map(scope => (
                              <span key={scope} className="rounded bg-gray-100 px-1.5 py-0.5 font-mono">{scope}</span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={k.isActive ? 'success' : 'gray'}>{k.isActive ? 'Hoạt động' : 'Đã thu hồi'}</Badge>
                        </td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{k.lastUsedAt ? formatDate(k.lastUsedAt) : '—'}</td>
                        <td className="px-4 py-3 text-gray-900">{k.requestCount?.toLocaleString('vi-VN')}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="icon" onClick={() => setViewApiKey(k)} title="Xem chi tiết API key">
                              <Eye className="w-4 h-4 text-gray-500" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => openEditApiKey(k)} title="Sửa API key">
                              <Edit3 className="w-4 h-4 text-indigo-500" />
                            </Button>
                          {k.isActive && (
                            <Button variant="ghost" size="icon" onClick={() => revokeKey(k.id)}>
                              <Trash2 className="w-4 h-4 text-red-500" />
                            </Button>
                          )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'settings' && (
        <Card>
          <CardHeader><CardTitle>Cài đặt khách sạn</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={saveSettings} className="space-y-5 max-w-4xl">
              <div className="flex items-center justify-between py-3 border-b border-gray-100">
                <div>
                  <p className="text-sm font-medium text-gray-900">Lưu nội dung hội thoại</p>
                  <p className="text-xs text-gray-400">Lưu text câu hỏi và câu trả lời vào database</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings(s => ({ ...s, saveConversations: !s.saveConversations }))}
                  className={`relative w-10 h-5 rounded-full transition-colors ${settings.saveConversations !== false ? 'bg-indigo-600' : 'bg-gray-200'}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.saveConversations !== false ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </button>
              </div>

              <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-3">
                <div>
                  <p className="text-sm font-medium text-gray-900">Chế độ vận hành bot</p>
                  <p className="text-xs text-gray-500">Điều khiển mức độ dùng LLM và khi nào chuyển sang nhân viên.</p>
                </div>
                <select
                  value={settings.botOperationMode ?? 'ai_full'}
                  onChange={e => setSettings(s => ({ ...s, botOperationMode: e.target.value }))}
                  className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm text-gray-900"
                >
                  <option value="ai_full">AI đầy đủ: bot tự trả lời và tự mở form/app khi phù hợp</option>
                  <option value="human_full">Người trực tiếp: tắt LLM, chuyển chat cho nhân viên</option>
                  <option value="hybrid_forms_auto">Hybrid: tự mở form/mini-app, chat thường chuyển nhân viên</option>
                  <option value="ai_suggest_human_approve">AI draft chờ duyệt: dùng cho luồng kiểm duyệt sau</option>
                </select>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">Chấm công bằng GPS</p>
                    <p className="text-xs text-gray-500">Staff mobile chỉ cho vào/ra ca khi ở gần tọa độ khách sạn.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), enabled: !(s.attendance?.enabled ?? false) } }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${settings.attendance?.enabled ? 'bg-emerald-600' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.attendance?.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="rounded-lg bg-white/80 p-3 text-xs text-emerald-900">
                  Cấu hình này chỉ áp dụng cho Staff Mobile. Nếu chưa có tọa độ riêng, có thể dùng tọa độ thời tiết của khách sạn làm điểm chấm công ban đầu.
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({
                      ...s,
                      attendance: {
                        ...(s.attendance ?? {}),
                        latitude: s.weatherLat ? Number(s.weatherLat) : s.attendance?.latitude,
                        longitude: s.weatherLng ? Number(s.weatherLng) : s.attendance?.longitude,
                        timezone: s.attendance?.timezone ?? s.timezone ?? 'Asia/Ho_Chi_Minh',
                      },
                    }))}
                    className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                  >
                    Lấy từ tọa độ thời tiết
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Latitude</Label>
                    <Input
                      type="number"
                      step="0.000001"
                      value={settings.attendance?.latitude ?? ''}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), latitude: e.target.value ? Number(e.target.value) : undefined } }))}
                      placeholder="VD: 21.028511"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Longitude</Label>
                    <Input
                      type="number"
                      step="0.000001"
                      value={settings.attendance?.longitude ?? ''}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), longitude: e.target.value ? Number(e.target.value) : undefined } }))}
                      placeholder="VD: 105.804817"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Timezone chấm công</Label>
                    <select
                      value={settings.attendance?.timezone ?? settings.timezone ?? 'Asia/Ho_Chi_Minh'}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), timezone: e.target.value } }))}
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                    >
                      <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh</option>
                      <option value="Asia/Bangkok">Asia/Bangkok</option>
                      <option value="Asia/Tokyo">Asia/Tokyo</option>
                      <option value="Asia/Seoul">Asia/Seoul</option>
                      <option value="Asia/Shanghai">Asia/Shanghai</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Bán kính cho phép (m)</Label>
                    <Input
                      type="number"
                      min="10"
                      value={settings.attendance?.allowedRadiusMeters ?? 100}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), allowedRadiusMeters: Number(e.target.value) } }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Sai số GPS tối đa (m)</Label>
                    <Input
                      type="number"
                      min="10"
                      value={settings.attendance?.maxAccuracyMeters ?? 100}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), maxAccuracyMeters: Number(e.target.value) } }))}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={!!settings.attendance?.requireCheckInPhoto}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), requireCheckInPhoto: e.target.checked } }))}
                    />
                    Bắt buộc ảnh check-in
                  </label>
                  <label className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={!!settings.attendance?.requireCheckOutPhoto}
                      onChange={e => setSettings(s => ({ ...s, attendance: { ...(s.attendance ?? {}), requireCheckOutPhoto: e.target.checked } }))}
                    />
                    Bắt buộc ảnh check-out
                  </label>
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">Cảnh báo survey thấp</p>
                    <p className="text-xs text-gray-500">Khi khách gửi điểm thấp hơn ngưỡng, hệ thống tạo notification cho staff.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({ ...s, surveyLowScoreNotificationsEnabled: !(s.surveyLowScoreNotificationsEnabled ?? true) }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${settings.surveyLowScoreNotificationsEnabled !== false ? 'bg-amber-500' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.surveyLowScoreNotificationsEnabled !== false ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Ngưỡng điểm thấp</Label>
                    <Input
                      type="number"
                      min="1"
                      max="5"
                      step="0.5"
                      value={settings.surveyLowScoreThreshold ?? 4}
                      onChange={e => setSettings(s => ({ ...s, surveyLowScoreThreshold: Number(e.target.value) }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Gửi cảnh báo tới</Label>
                    <select
                      value={settings.surveyLowScoreDepartment ?? 'frontdesk'}
                      onChange={e => setSettings(s => ({ ...s, surveyLowScoreDepartment: e.target.value }))}
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                    >
                      <option value="all_hotel">Toàn khách sạn</option>
                      {departmentOptions.map(option => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <FieldHint text="Mặc định là nhỏ hơn 4/5. Ví dụ khách chấm 3 điểm sẽ tạo notification ưu tiên cao; 1-2 điểm là khẩn cấp." />
              </div>

              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-4">
                <div>
                  <p className="text-sm font-medium text-gray-900">Thứ tự ưu tiên routing</p>
                  <p className="text-xs text-gray-500">Số nhỏ hơn được ưu tiên trước khi chat match nhiều nguồn cùng lúc.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {ROUTING_PRIORITY_OPTIONS.map(option => (
                    <div key={option.key} className="rounded-lg border border-white/70 bg-white p-3 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <Label>{option.label}</Label>
                          <p className="mt-0.5 text-xs text-gray-500">{option.description}</p>
                        </div>
                        <select
                          value={settings.routingPriorities?.[option.key] ?? DEFAULT_ROUTING_PRIORITIES[option.key]}
                          onChange={e => setSettings(s => ({
                            ...s,
                            routingPriorities: {
                              ...(s.routingPriorities ?? {}),
                              [option.key]: Number(e.target.value),
                            },
                          }))}
                          className="w-24 rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900"
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(value => (
                            <option key={value} value={value}>{value}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
                <FieldHint text="Khuyến nghị mặc định: Mini-apps 1, Service 2, Scenarios 3, Live APIs 4, RAG 9. Không nên đặt RAG quá cao nếu khách hay cần mở form/app bằng keyword rõ." />
              </div>

              <div className="rounded-xl border border-gray-200 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">Telegram thông báo dịch vụ</p>
                    <p className="text-xs text-gray-400">Gửi thông tin form dịch vụ mới vào Telegram group của khách sạn</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({
                      ...s,
                      serviceNotifications: {
                        ...(s.serviceNotifications ?? {}),
                        telegram: {
                          ...(s.serviceNotifications?.telegram ?? {}),
                          enabled: !(s.serviceNotifications?.telegram?.enabled ?? false),
                        },
                      },
                    }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${settings.serviceNotifications?.telegram?.enabled ? 'bg-indigo-600' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.serviceNotifications?.telegram?.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Telegram Bot Token</Label>
                    <Input
                      value={settings.serviceNotifications?.telegram?.botToken ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        serviceNotifications: {
                          ...(s.serviceNotifications ?? {}),
                          telegram: { ...(s.serviceNotifications?.telegram ?? {}), botToken: e.target.value },
                        },
                      }))}
                      placeholder="123456:ABC..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Telegram Chat ID</Label>
                    <Input
                      value={settings.serviceNotifications?.telegram?.chatId ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        serviceNotifications: {
                          ...(s.serviceNotifications ?? {}),
                          telegram: { ...(s.serviceNotifications?.telegram ?? {}), chatId: e.target.value },
                        },
                      }))}
                      placeholder="-1001234567890"
                    />
                  </div>
                </div>
                <FieldHint text="Tạo bot bằng @BotFather, thêm bot vào group, lấy chat_id rồi bật cấu hình này. Nếu để trống, backend có thể dùng TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID trong .env." />
              </div>

              <NotificationWorkflowEditor
                rules={settings.serviceNotifications?.rules ?? []}
                services={services}
                departments={hotelDepartments}
                onChange={rules => setSettings(s => ({
                  ...s,
                  serviceNotifications: {
                    ...(s.serviceNotifications ?? {}),
                    rules,
                  },
                }))}
              />

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">VietQR cho Food Order</p>
                    <p className="text-xs text-gray-500">Tuỳ chọn thanh toán QR theo từng khách sạn. Tắt thì food-order không hiển thị QR và vẫn thanh toán tay như cũ.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({
                      ...s,
                      restaurant: {
                        ...(s.restaurant ?? {}),
                        vietqr: {
                          ...(s.restaurant?.vietqr ?? {}),
                          enabled: !(s.restaurant?.vietqr?.enabled ?? false),
                        },
                      },
                    }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${settings.restaurant?.vietqr?.enabled ? 'bg-emerald-600' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.restaurant?.vietqr?.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="space-y-1.5">
                  <Label>Nhà cung cấp webhook</Label>
                  <select
                    value={settings.restaurant?.vietqr?.provider ?? 'generic'}
                    onChange={e => setSettings(s => ({
                      ...s,
                      restaurant: {
                        ...(s.restaurant ?? {}),
                        vietqr: {
                          ...(s.restaurant?.vietqr ?? {}),
                          provider: e.target.value,
                        },
                      },
                    }))}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                  >
                    <option value="generic">Generic / payload tự map</option>
                    <option value="casso">Casso</option>
                    <option value="sepay">Sepay</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['bankCode', 'Mã ngân hàng', 'Nên nhập BIN 6 số (VD: 970436); hoặc VCB, BIDV, TCB'],
                    ['accountNo', 'Số tài khoản', 'Số tài khoản nhận tiền'],
                    ['accountName', 'Tên tài khoản', 'Tên chủ tài khoản'],
                    ['template', 'Template QR', 'compact2'],
                    ['descriptionPrefix', 'Tiền tố nội dung CK', 'FOOD'],
                    ['webhookSecret', 'Webhook secret (bắt buộc)', 'Secret dài, ngẫu nhiên; dùng làm API Key ở SePay'],
                    ['toleranceAmount', 'Ngưỡng lệch chấp nhận (VND)', 'VD: 1000; để trống = phải khớp đúng'],
                  ].map(([key, label, placeholder]) => (
                    <div key={key} className="space-y-1.5">
                      <Label>{label}</Label>
                      <Input
                        value={settings.restaurant?.vietqr?.[key] ?? ''}
                        onChange={e => setSettings(s => ({
                          ...s,
                          restaurant: {
                            ...(s.restaurant ?? {}),
                            vietqr: {
                              ...(s.restaurant?.vietqr ?? {}),
                              [key]: e.target.value,
                            },
                          },
                        }))}
                        placeholder={placeholder}
                      />
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5 rounded-lg border border-emerald-100 bg-white/70 p-3">
                  <Label>Production webhook URL</Label>
                  <div className="flex gap-2">
                    <Input value={restaurantWebhookUrl} readOnly className="font-mono text-xs" />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => copyText(restaurantWebhookUrl, 'Đã sao chép webhook URL Food Order')}
                    >
                      <Copy className="w-4 h-4" /> Copy
                    </Button>
                  </div>
                  <FieldHint text="URL này được backend tạo theo khách sạn và nghiệp vụ. Bắt buộc nhập Webhook secret: chưa có secret thì webhook bị từ chối. SePay: chọn xác thực API Key và dán secret (gửi qua header Authorization: Apikey ...). Generic: gửi header x-vietqr-secret. Không đưa secret lên URL." />
                </div>
                <FieldHint text="QR dùng mã bill làm nội dung chuyển khoản. Tiền về luôn được ghi đúng số thực nhận; thiếu, thừa, lệch nhỏ hoặc không tìm thấy bill sẽ hiện trong mục Cần tra soát ở tab Bills và gửi thông báo cho bộ phận nhà hàng. Lệch trong ngưỡng: phần thiếu được ghi điều chỉnh để bill thành đã trả." />
                <div className="space-y-1.5 rounded-lg border border-emerald-100 bg-white/70 p-3">
                  <Label>Gọi món tại bàn (QR bàn)</Label>
                  <select
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm"
                    value={settings.restaurant?.tableOrderingMode ?? 'confirm_first_order'}
                    onChange={e => setSettings(s => ({ ...s, restaurant: { ...(s.restaurant ?? {}), tableOrderingMode: e.target.value } }))}
                  >
                    <option value="confirm_first_order">Khách tự mở, staff xác nhận order đầu (khuyến nghị)</option>
                    <option value="staff_open">Staff phải mở bàn trước</option>
                    <option value="open">Mở tự do (không xác nhận)</option>
                  </select>
                  <FieldHint text="QR bàn không chứa API key. Khách xác nhận: order đầu tiên của mỗi bill bàn chờ staff bấm Xác nhận, các order sau vào thẳng bếp. Staff mở bàn: khách chỉ gọi món được sau khi staff bấm Mở bàn. QR bị lộ thì bấm Đổi QR ở tab Bàn và in lại." />
                  <div className="space-y-1.5 pt-2">
                    <Label>Cảnh báo bàn mở quá lâu (giờ)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={48}
                      placeholder="Mặc định 3"
                      value={settings.restaurant?.tableIdleWarnHours ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        restaurant: {
                          ...(s.restaurant ?? {}),
                          tableIdleWarnHours: e.target.value === '' ? undefined : Number(e.target.value),
                        },
                      }))}
                    />
                    <FieldHint text="Bill bàn còn mở mà quá số giờ này không có order hay thanh toán mới thì báo bộ phận nhà hàng một lần. Không tự đóng bàn. Để trống = 3 giờ, 0 = tắt." />
                  </div>
                </div>
                <div className="space-y-3 rounded-lg border border-emerald-100 bg-white/70 p-3">
                  <Label>Phí phục vụ &amp; VAT của bill nhà hàng</Label>
                  <div className="grid grid-cols-2 gap-3">
                    {([
                      ['serviceChargePercent', 'Phí phục vụ (%)', 'VD: 5'],
                      ['vatPercent', 'VAT (%)', 'VD: 8 hoặc 10'],
                      ['roundingUnit', 'Làm tròn tổng bill tới (VND)', 'VD: 1000; trống = không làm tròn'],
                    ] as const).map(([key, label, placeholder]) => (
                      <div key={key} className="space-y-1.5">
                        <Label>{label}</Label>
                        <Input
                          type="number"
                          min={0}
                          value={settings.restaurant?.billing?.[key] ?? ''}
                          onChange={e => setSettings(s => ({
                            ...s,
                            restaurant: {
                              ...(s.restaurant ?? {}),
                              billing: {
                                ...(s.restaurant?.billing ?? {}),
                                [key]: e.target.value === '' ? undefined : Number(e.target.value),
                              },
                            },
                          }))}
                          placeholder={placeholder}
                        />
                      </div>
                    ))}
                  </div>
                  {([
                    ['pricesIncludeVat', 'Giá menu đã gồm VAT', false],
                    ['vatOnServiceCharge', 'Tính VAT trên cả phí phục vụ', true],
                  ] as const).map(([key, label, fallback]) => (
                    <label key={key} className="flex items-center gap-2 text-sm text-gray-700">
                      <input
                        type="checkbox"
                        checked={settings.restaurant?.billing?.[key] ?? fallback}
                        onChange={e => setSettings(s => ({
                          ...s,
                          restaurant: {
                            ...(s.restaurant ?? {}),
                            billing: { ...(s.restaurant?.billing ?? {}), [key]: e.target.checked },
                          },
                        }))}
                      />
                      {label}
                    </label>
                  ))}
                  <FieldHint text="Tỷ lệ được chụp vào bill lúc bill được tạo: đổi ở đây chỉ áp dụng cho bill mới, không đổi bill đang mở. Giá đã gồm VAT thì VAT chỉ hiển thị phần nằm trong giá, không cộng thêm." />
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-4">
                <div>
                  <p className="text-sm font-medium text-gray-900">Giặt là: giặt nhanh và giờ lấy/trả đồ</p>
                  <p className="text-xs text-gray-500">Để trống ô nào thì dùng giá trị mặc định ghi trong ô.</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="col-span-2 flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={settings.laundry?.express?.enabled ?? true}
                      onChange={e => setSettings(s => ({
                        ...s,
                        laundry: { ...(s.laundry ?? {}), express: { ...(s.laundry?.express ?? {}), enabled: e.target.checked } },
                      }))}
                    />
                    Nhận giặt nhanh
                  </label>
                  {([
                    ['surchargePercent', 'Phụ phí giặt nhanh (%)', 'Mặc định 50'],
                    ['turnaroundHours', 'Giặt nhanh trả sau (giờ)', 'Mặc định 4'],
                  ] as const).map(([key, label, placeholder]) => (
                    <div key={key} className="space-y-1.5">
                      <Label>{label}</Label>
                      <Input
                        type="number"
                        min={0}
                        placeholder={placeholder}
                        value={settings.laundry?.express?.[key] ?? ''}
                        onChange={e => setSettings(s => ({
                          ...s,
                          laundry: {
                            ...(s.laundry ?? {}),
                            express: { ...(s.laundry?.express ?? {}), [key]: e.target.value === '' ? undefined : Number(e.target.value) },
                          },
                        }))}
                      />
                    </div>
                  ))}
                  {([
                    ['cutoffTime', 'Giờ chốt nhận đồ trả trong ngày', 'Mặc định 10:00'],
                    ['returnTime', 'Giờ trả đồ giặt thường', 'Mặc định 18:00'],
                  ] as const).map(([key, label, placeholder]) => (
                    <div key={key} className="space-y-1.5">
                      <Label>{label}</Label>
                      <Input
                        type="time"
                        placeholder={placeholder}
                        value={settings.laundry?.schedule?.[key] ?? ''}
                        onChange={e => setSettings(s => ({
                          ...s,
                          laundry: {
                            ...(s.laundry ?? {}),
                            schedule: { ...(s.laundry?.schedule ?? {}), [key]: e.target.value || undefined },
                          },
                        }))}
                      />
                    </div>
                  ))}
                  <div className="col-span-2 space-y-1.5">
                    <Label>Khung giờ lấy đồ</Label>
                    {/* Sửa tự do, tách khung giờ khi rời ô (gõ dấu phẩy không bị mất). */}
                    <Input
                      key={(settings.laundry?.schedule?.pickupSlots ?? []).join(',')}
                      placeholder="Mặc định 07:00-09:00, 09:00-11:00, 13:00-15:00, 17:00-19:00"
                      defaultValue={(settings.laundry?.schedule?.pickupSlots ?? []).join(', ')}
                      onBlur={e => setSettings(s => ({
                        ...s,
                        laundry: {
                          ...(s.laundry ?? {}),
                          schedule: {
                            ...(s.laundry?.schedule ?? {}),
                            pickupSlots: e.target.value.trim()
                              ? e.target.value.split(',').map(slot => slot.trim()).filter(Boolean)
                              : undefined,
                          },
                        },
                      }))}
                    />
                  </div>
                  {([
                    ['slotDays', 'Khách chọn trước tối đa (ngày)', 'Mặc định 2'],
                    ['pickupDueMinutes', 'Không chọn giờ: lấy đồ trong (phút)', 'Mặc định 30'],
                    ['guestConfirmMinutes', 'Chờ khách xác nhận giá mới (phút)', 'Mặc định 30'],
                  ] as const).map(([key, label, placeholder]) => (
                    <div key={key} className="space-y-1.5">
                      <Label>{label}</Label>
                      <Input
                        type="number"
                        min={1}
                        placeholder={placeholder}
                        value={settings.laundry?.schedule?.[key] ?? ''}
                        onChange={e => setSettings(s => ({
                          ...s,
                          laundry: {
                            ...(s.laundry ?? {}),
                            schedule: { ...(s.laundry?.schedule ?? {}), [key]: e.target.value === '' ? undefined : Number(e.target.value) },
                          },
                        }))}
                      />
                    </div>
                  ))}
                  <div className="space-y-1.5">
                    <Label>Giặt khô cộng thêm (ngày)</Label>
                    <Input
                      type="number"
                      min={0}
                      placeholder="Mặc định 1"
                      value={settings.laundry?.schedule?.extraDaysByService?.dry_clean ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        laundry: {
                          ...(s.laundry ?? {}),
                          schedule: {
                            ...(s.laundry?.schedule ?? {}),
                            extraDaysByService: {
                              ...(s.laundry?.schedule?.extraDaysByService ?? {}),
                              dry_clean: e.target.value === '' ? undefined : Number(e.target.value),
                            },
                          },
                        },
                      }))}
                    />
                  </div>
                  <label className="flex items-center gap-2 self-end text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={settings.laundry?.slaAlerts ?? true}
                      onChange={e => setSettings(s => ({ ...s, laundry: { ...(s.laundry ?? {}), slaAlerts: e.target.checked } }))}
                    />
                    Báo trễ lấy đồ / quá hạn trả
                  </label>
                </div>
                <div className="space-y-3 rounded-lg border border-indigo-100 bg-white/70 p-3">
                  <Label>Kiểm đồ &amp; bồi thường</Label>
                  <div className="grid grid-cols-3 gap-3">
                    {([
                      ['priceAdjust', 'percent', 'Tự điều chỉnh giá tới (%)', '10'],
                      ['priceAdjust', 'amount', 'Hoặc tối đa (VND, 0 = không dùng)', '0'],
                      ['compensation', 'maxMultiple', 'Trần bồi thường (× giá giặt)', '10'],
                    ] as const).map(([group, key, label, placeholder]) => (
                      <div key={`${group}.${key}`} className="space-y-1.5">
                        <Label>{label}</Label>
                        <Input
                          type="number"
                          min={0}
                          placeholder={placeholder}
                          value={(settings.laundry as any)?.[group]?.[key] ?? ''}
                          onChange={e => setSettings(s => ({
                            ...s,
                            laundry: {
                              ...(s.laundry ?? {}),
                              [group]: { ...((s.laundry as any)?.[group] ?? {}), [key]: e.target.value === '' ? undefined : Number(e.target.value) },
                            },
                          }))}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <label className="col-span-2 flex items-center gap-2 text-sm text-gray-700">
                      <input
                        type="checkbox"
                        checked={(settings.laundry as any)?.externalGuests?.enabled === true}
                        onChange={e => setSettings(s => ({ ...s, laundry: { ...(s.laundry ?? {}), externalGuests: { ...((s.laundry as any)?.externalGuests ?? {}), enabled: e.target.checked } } }))}
                      />
                      Nhận khách ngoài (không lưu trú) qua QR công khai
                    </label>
                    <div className="space-y-1.5">
                      <Label>Order đang mở tối đa / số điện thoại</Label>
                      <Input
                        type="number"
                        min={1}
                        placeholder="3"
                        value={(settings.laundry as any)?.externalGuests?.maxOpenOrdersPerPhone ?? ''}
                        onChange={e => setSettings(s => ({ ...s, laundry: { ...(s.laundry ?? {}), externalGuests: { ...((s.laundry as any)?.externalGuests ?? {}), maxOpenOrdersPerPhone: e.target.value === '' ? undefined : Number(e.target.value) } } }))}
                      />
                    </div>
                  </div>
                  <FieldHint text="Khách ngoài: bắt buộc tên và số điện thoại, không ghi vào phòng, chỉ xem order bằng mã trả về lúc đặt. In QR ở trang Giặt là → Catalog & Giá → QR khách ngoài." />
                  <FieldHint text="Sau khi kiểm đồ, nếu tổng mới không vượt tổng khách khai cộng phạm vi trên (đặt cả % và số tiền thì lấy mức nhỏ hơn) và khách đã tick đồng ý lúc đặt, giá mới áp dụng ngay; vượt thì order chờ khách xác nhận trên mini-app, quá thời gian chờ thì báo staff gọi khách. Bồi thường vượt trần (bội số × đơn giá món × số món) cần quản lý." />
                </div>
                <FieldHint text="Giặt thường: đồ lấy trước giờ chốt được trả trong ngày vào giờ trả, sau giờ chốt trả ngày hôm sau; giặt khô cộng thêm số ngày ở trên. Giặt nhanh: trả sau số giờ cấu hình kể từ cuối khung lấy đồ. Phụ phí và hạn trả được chụp vào order lúc khách đặt." />
                <div className="space-y-3 rounded-lg border border-indigo-100 bg-white/70 p-3">
                  <Label>Phí phục vụ &amp; VAT của giặt là</Label>
                  <div className="grid grid-cols-2 gap-3">
                    {([
                      ['serviceChargePercent', 'Phí phục vụ (%)', '0'],
                      ['vatPercent', 'VAT (%)', '8'],
                      ['roundingUnit', 'Làm tròn tổng tới (VND)', 'trống = không làm tròn'],
                    ] as const).map(([key, label, placeholder]) => (
                      <div key={key} className="space-y-1.5">
                        <Label>{label}</Label>
                        <Input
                          type="number"
                          min={0}
                          value={settings.laundry?.billing?.[key] ?? ''}
                          onChange={e => setSettings(s => ({
                            ...s,
                            laundry: {
                              ...(s.laundry ?? {}),
                              billing: { ...(s.laundry?.billing ?? {}), [key]: e.target.value === '' ? undefined : Number(e.target.value) },
                            },
                          }))}
                          placeholder={placeholder}
                        />
                      </div>
                    ))}
                  </div>
                  {([
                    ['pricesIncludeVat', 'Giá giặt đã gồm VAT', true],
                    ['vatOnServiceCharge', 'Tính VAT trên cả phí phục vụ', true],
                  ] as const).map(([key, label, fallback]) => (
                    <label key={key} className="flex items-center gap-2 text-sm text-gray-700">
                      <input
                        type="checkbox"
                        checked={settings.laundry?.billing?.[key] ?? fallback}
                        onChange={e => setSettings(s => ({
                          ...s,
                          laundry: { ...(s.laundry ?? {}), billing: { ...(s.laundry?.billing ?? {}), [key]: e.target.checked } },
                        }))}
                      />
                      {label}
                    </label>
                  ))}
                  <FieldHint text="Mặc định: VAT 8% đã gồm trong giá, không phí phục vụ (tổng khách trả không đổi, chỉ tách VAT). Tính trên tiền món + phụ phí giặt nhanh, chụp vào order lúc khách đặt." />
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-4">
                <div>
                  <p className="text-sm font-medium text-gray-900">Thu tiền dịch vụ: ghi vào phòng và hoàn tiền</p>
                  <p className="text-xs text-gray-500">Áp dụng cho các dịch vụ dùng sổ giao dịch chung (hiện là giặt là).</p>
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={settings.billing?.roomCharge?.enabled ?? true}
                    onChange={e => setSettings(s => ({
                      ...s,
                      billing: { ...(s.billing ?? {}), roomCharge: { ...(s.billing?.roomCharge ?? {}), enabled: e.target.checked } },
                    }))}
                  />
                  Cho ghi vào phòng (thu lúc checkout)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Hạn mức ghi phòng mỗi phòng (VND)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={settings.billing?.roomCharge?.limitPerRoom ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        billing: { ...(s.billing ?? {}), roomCharge: { ...(s.billing?.roomCharge ?? {}), limitPerRoom: e.target.value === '' ? undefined : Number(e.target.value) } },
                      }))}
                      placeholder="5000000; 0 = không giới hạn"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Hoàn/điều chỉnh trên mức này cần quản lý (VND)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={settings.billing?.refundApprovalThreshold ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        billing: { ...(s.billing ?? {}), refundApprovalThreshold: e.target.value === '' ? undefined : Number(e.target.value) },
                      }))}
                      placeholder="500000"
                    />
                  </div>
                </div>
                <FieldHint text="Chỉ ghi vào phòng khi số phòng đã xác thực (đặt từ tablet/key gắn phòng, hoặc staff xác nhận). Hạn mức tính tổng các khoản đang mở của phòng. Vượt ngưỡng hoàn tiền thì chỉ người có quyền billing:refund:approve (quản trị khách sạn) làm được." />
              </div>

              <div className="rounded-xl border border-cyan-200 bg-cyan-50/60 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">VietQR cho Laundry</p>
                    <p className="text-xs text-gray-500">Tuỳ chọn thanh toán QR cho order giặt là. Tắt thì laundry vẫn thanh toán tay như cũ.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({
                      ...s,
                      laundry: {
                        ...(s.laundry ?? {}),
                        vietqr: {
                          ...(s.laundry?.vietqr ?? {}),
                          enabled: !(s.laundry?.vietqr?.enabled ?? false),
                        },
                      },
                    }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${settings.laundry?.vietqr?.enabled ? 'bg-cyan-600' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.laundry?.vietqr?.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="space-y-1.5">
                  <Label>Nhà cung cấp webhook</Label>
                  <select
                    value={settings.laundry?.vietqr?.provider ?? 'generic'}
                    onChange={e => setSettings(s => ({
                      ...s,
                      laundry: {
                        ...(s.laundry ?? {}),
                        vietqr: {
                          ...(s.laundry?.vietqr ?? {}),
                          provider: e.target.value,
                        },
                      },
                    }))}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                  >
                    <option value="generic">Generic / payload tự map</option>
                    <option value="casso">Casso</option>
                    <option value="sepay">Sepay</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['bankCode', 'Mã ngân hàng', 'VD: VCB, BIDV, TCB'],
                    ['accountNo', 'Số tài khoản', 'Số tài khoản nhận tiền'],
                    ['accountName', 'Tên tài khoản', 'Tên chủ tài khoản'],
                    ['template', 'Template QR', 'compact2'],
                    ['descriptionPrefix', 'Tiền tố nội dung CK', 'LAUNDRY'],
                    ['webhookSecret', 'Webhook secret (bắt buộc)', 'Secret dài, ngẫu nhiên; dùng làm API Key ở SePay'],
                  ].map(([key, label, placeholder]) => (
                    <div key={key} className="space-y-1.5">
                      <Label>{label}</Label>
                      <Input
                        value={settings.laundry?.vietqr?.[key] ?? ''}
                        onChange={e => setSettings(s => ({
                          ...s,
                          laundry: {
                            ...(s.laundry ?? {}),
                            vietqr: {
                              ...(s.laundry?.vietqr ?? {}),
                              [key]: e.target.value,
                            },
                          },
                        }))}
                        placeholder={placeholder}
                      />
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5 rounded-lg border border-cyan-100 bg-white/70 p-3">
                  <Label>Production webhook URL</Label>
                  <div className="flex gap-2">
                    <Input value={laundryWebhookUrl} readOnly className="font-mono text-xs" />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => copyText(laundryWebhookUrl, 'Đã sao chép webhook URL Laundry')}
                    >
                      <Copy className="w-4 h-4" /> Copy
                    </Button>
                  </div>
                  <FieldHint text="URL này được backend tạo theo khách sạn và nghiệp vụ. Bắt buộc nhập Webhook secret: chưa có secret thì webhook bị từ chối. SePay: chọn xác thực API Key và dán secret (gửi qua header Authorization: Apikey ...). Generic: gửi header x-vietqr-secret. Không đưa secret lên URL." />
                </div>
                <FieldHint text="QR sẽ dùng mã order giặt là làm nội dung chuyển khoản. Webhook hoặc đối soát batch khớp tiền sẽ tự chuyển bill laundry sang đã thanh toán." />
              </div>

              <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">Duyệt chi phí</p>
                    <p className="text-xs text-gray-500">Cấu hình ngưỡng tự duyệt và ngưỡng cần quản lý duyệt cho chi phí phát sinh.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({
                      ...s,
                      expenseApprovalPolicy: {
                        ...(s.expenseApprovalPolicy ?? {}),
                        enabled: !(s.expenseApprovalPolicy?.enabled ?? true),
                      },
                    }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${(settings.expenseApprovalPolicy?.enabled ?? true) ? 'bg-purple-600' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${(settings.expenseApprovalPolicy?.enabled ?? true) ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="space-y-1.5">
                    <Label>Tự duyệt dưới</Label>
                    <Input
                      type="number"
                      min="0"
                      step="10000"
                      value={settings.expenseApprovalPolicy?.autoApproveBelow ?? 200000}
                      onChange={e => setSettings(s => ({
                        ...s,
                        expenseApprovalPolicy: {
                          ...(s.expenseApprovalPolicy ?? {}),
                          autoApproveBelow: Number(e.target.value),
                        },
                      }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Quản lý duyệt từ</Label>
                    <Input
                      type="number"
                      min="0"
                      step="10000"
                      value={settings.expenseApprovalPolicy?.managerApprovalFrom ?? 200000}
                      onChange={e => setSettings(s => ({
                        ...s,
                        expenseApprovalPolicy: {
                          ...(s.expenseApprovalPolicy ?? {}),
                          managerApprovalFrom: Number(e.target.value),
                        },
                      }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tài chính lưu ý từ</Label>
                    <Input
                      type="number"
                      min="0"
                      step="100000"
                      value={settings.expenseApprovalPolicy?.financeApprovalFrom ?? 1000000}
                      onChange={e => setSettings(s => ({
                        ...s,
                        expenseApprovalPolicy: {
                          ...(s.expenseApprovalPolicy ?? {}),
                          financeApprovalFrom: Number(e.target.value),
                        },
                      }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tiền tệ</Label>
                    <select
                      value={settings.expenseApprovalPolicy?.currency ?? 'VND'}
                      onChange={e => setSettings(s => ({
                        ...s,
                        expenseApprovalPolicy: {
                          ...(s.expenseApprovalPolicy ?? {}),
                          currency: e.target.value,
                        },
                      }))}
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                    >
                      <option value="VND">VND</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>
                <FieldHint text="Mặc định dưới 200.000 VND tự duyệt, từ 200.000 VND tạo phiếu chờ duyệt. Ngưỡng tài chính là mốc để sau này mở rộng duyệt nhiều cấp." />
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 space-y-4">
                <div>
                  <p className="text-sm font-medium text-gray-900">SLA bảo trì theo mức độ</p>
                  <p className="text-xs text-gray-500">Tự điền hạn phản hồi và hạn hoàn thành khi tạo phiếu maintenance mới.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  {([
                    ['low', 'Nhẹ', 120, 72],
                    ['medium', 'Bình thường', 30, 24],
                    ['high', 'Cần xử lý sớm', 15, 8],
                    ['urgent', 'Khẩn cấp', 5, 2],
                  ] as const).map(([severity, label, responseDefault, completionDefault]) => (
                    <div key={severity} className="rounded-lg border border-white/80 bg-white p-3 space-y-3">
                      <p className="text-sm font-semibold text-gray-900">{label}</p>
                      <div className="space-y-1.5">
                        <Label>Phản hồi sau phút</Label>
                        <Input
                          type="number"
                          min="0"
                          value={settings.maintenance?.slaBySeverity?.[severity]?.responseMinutes ?? responseDefault}
                          onChange={e => setSettings(s => ({
                            ...s,
                            maintenance: {
                              ...(s.maintenance ?? {}),
                              slaBySeverity: {
                                ...(s.maintenance?.slaBySeverity ?? {}),
                                [severity]: {
                                  ...(s.maintenance?.slaBySeverity?.[severity] ?? {}),
                                  responseMinutes: Number(e.target.value),
                                },
                              },
                            },
                          }))}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Hoàn thành sau giờ</Label>
                        <Input
                          type="number"
                          min="0"
                          value={settings.maintenance?.slaBySeverity?.[severity]?.completionHours ?? completionDefault}
                          onChange={e => setSettings(s => ({
                            ...s,
                            maintenance: {
                              ...(s.maintenance ?? {}),
                              slaBySeverity: {
                                ...(s.maintenance?.slaBySeverity ?? {}),
                                [severity]: {
                                  ...(s.maintenance?.slaBySeverity?.[severity] ?? {}),
                                  completionHours: Number(e.target.value),
                                },
                              },
                            },
                          }))}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <FieldHint text="Để 0 nếu không muốn tự tạo deadline cho mức đó. Notification quá hạn phản hồi/hoàn thành được cron kiểm tra mỗi phút; notification duyệt chi phí bảo trì gửi theo rules hoặc fallback tới accounting/quản lý." />
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">Google Sheets cho Maintenance</p>
                    <p className="text-xs text-gray-500">Đồng bộ phiếu báo lỗi và timeline worklog sang Google Sheets để staff theo dõi ngoài hệ thống.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings(s => ({
                      ...s,
                      maintenance: {
                        ...(s.maintenance ?? {}),
                        googleSheets: {
                          ...(s.maintenance?.googleSheets ?? {}),
                          enabled: !(s.maintenance?.googleSheets?.enabled ?? false),
                        },
                      },
                    }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${settings.maintenance?.googleSheets?.enabled ? 'bg-sky-600' : 'bg-gray-200'}`}
                  >
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.maintenance?.googleSheets?.enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Spreadsheet ID</Label>
                    <Input
                      value={settings.maintenance?.googleSheets?.spreadsheetId ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        maintenance: {
                          ...(s.maintenance ?? {}),
                          googleSheets: { ...(s.maintenance?.googleSheets ?? {}), spreadsheetId: e.target.value },
                        },
                      }))}
                      placeholder="1AbCdEf..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Service account email</Label>
                    <Input
                      value={settings.maintenance?.googleSheets?.serviceAccountEmail ?? ''}
                      onChange={e => setSettings(s => ({
                        ...s,
                        maintenance: {
                          ...(s.maintenance ?? {}),
                          googleSheets: { ...(s.maintenance?.googleSheets ?? {}), serviceAccountEmail: e.target.value },
                        },
                      }))}
                      placeholder="bot-sync@project.iam.gserviceaccount.com"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tab ticket</Label>
                    <Input
                      value={settings.maintenance?.googleSheets?.ticketsSheetName ?? 'Maintenance Tickets'}
                      onChange={e => setSettings(s => ({
                        ...s,
                        maintenance: {
                          ...(s.maintenance ?? {}),
                          googleSheets: { ...(s.maintenance?.googleSheets ?? {}), ticketsSheetName: e.target.value },
                        },
                      }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tab timeline</Label>
                    <Input
                      value={settings.maintenance?.googleSheets?.timelineSheetName ?? 'Maintenance Timeline'}
                      onChange={e => setSettings(s => ({
                        ...s,
                        maintenance: {
                          ...(s.maintenance ?? {}),
                          googleSheets: { ...(s.maintenance?.googleSheets ?? {}), timelineSheetName: e.target.value },
                        },
                      }))}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Private key</Label>
                  <textarea
                    value={settings.maintenance?.googleSheets?.privateKey ?? ''}
                    onChange={e => setSettings(s => ({
                      ...s,
                      maintenance: {
                        ...(s.maintenance ?? {}),
                        googleSheets: { ...(s.maintenance?.googleSheets ?? {}), privateKey: e.target.value },
                      },
                    }))}
                    rows={4}
                    placeholder="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
                  />
                </div>
                <FieldHint text="Tạo service account trên Google Cloud, bật Google Sheets API, rồi share file Sheet cho email service account với quyền Editor. Nếu sync lỗi, maintenance vẫn hoạt động và backend chỉ log cảnh báo." />
              </div>

              <div className="space-y-1.5">
                <Label title="Ngưỡng điểm để giữ chunk trong RAG. Điểm càng cao thì càng chặt.">Ngưỡng RAG score (0.1 - 1.0)</Label>
                <Input
                  type="number"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={settings.ragScoreThreshold ?? 0.5}
                  onChange={e => setSettings(s => ({ ...s, ragScoreThreshold: parseFloat(e.target.value) }))}
                />
                <FieldHint text="Chunks có score thấp hơn sẽ bị bỏ qua trong RAG." />
              </div>

              <div className="space-y-1.5">
                <Label title="Điều chỉnh tốc độ giọng đọc. 1.0 là mặc định.">Tốc độ TTS (0.5 - 2.0)</Label>
                <Input
                  type="number"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={settings.ttsSpeed ?? 1.0}
                  onChange={e => setSettings(s => ({ ...s, ttsSpeed: parseFloat(e.target.value) }))}
                />
              </div>

             <div className="space-y-1.5">
  <Label title="Prompt riêng cho khách sạn này. Để trống thì dùng prompt mặc định.">System prompt tùy chỉnh</Label>
  <textarea
    value={settings.llmSystemPrompt ?? ''}
    onChange={e => setSettings(s => ({ ...s, llmSystemPrompt: e.target.value }))}
    rows={4}
    placeholder="Để trống để dùng prompt mặc định..."
    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
  />
  <FieldHint text="Dùng để thêm luật riêng cho khách sạn: giọng điệu, chính sách, xưng hô." />
</div>

<div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-4">
  <div className="flex items-start justify-between gap-4">
    <div>
      <p className="text-sm font-semibold text-gray-900">Context cho LLM</p>
      <p className="text-xs text-gray-500">Cho phép LLM biết ngữ cảnh tablet, yêu cầu dịch vụ, đặt món và giặt là gần đây.</p>
    </div>
    <button
      type="button"
      onClick={() => setSettings(s => ({ ...s, llmContext: { ...(s.llmContext ?? {}), enabled: !(s.llmContext?.enabled ?? true) } }))}
      className={`relative w-10 h-5 rounded-full transition-colors ${(settings.llmContext?.enabled ?? true) ? 'bg-indigo-600' : 'bg-gray-200'}`}
    >
      <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${(settings.llmContext?.enabled ?? true) ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  </div>

  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
    <div className="space-y-1.5">
      <Label>Số hoạt động gần nhất</Label>
      <Input
        type="number"
        min="0"
        max="20"
        value={settings.llmContext?.maxRecentActivities ?? 5}
        onChange={e => setSettings(s => ({ ...s, llmContext: { ...(s.llmContext ?? {}), maxRecentActivities: Number(e.target.value) } }))}
      />
    </div>
    <div className="space-y-1.5">
      <Label>Số message history</Label>
      <Input
        type="number"
        min="0"
        max="20"
        value={settings.llmContext?.maxConversationMessages ?? 6}
        onChange={e => setSettings(s => ({ ...s, llmContext: { ...(s.llmContext ?? {}), maxConversationMessages: Number(e.target.value) } }))}
      />
    </div>
    <div className="space-y-1.5">
      <Label>Giới hạn ký tự context</Label>
      <Input
        type="number"
        min="500"
        max="12000"
        step="500"
        value={settings.llmContext?.maxChars ?? 3000}
        onChange={e => setSettings(s => ({ ...s, llmContext: { ...(s.llmContext ?? {}), maxChars: Number(e.target.value) } }))}
      />
    </div>
  </div>

  <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
    {([
      ['includeApiKeyContext', 'Tablet/phòng/bàn'],
      ['includeServiceSubmissions', 'Yêu cầu dịch vụ'],
      ['includeFoodOrders', 'Đặt món'],
      ['includeLaundryOrders', 'Giặt là'],
    ] as const).map(([key, label]) => (
      <label key={key} className="flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={settings.llmContext?.[key] !== false}
          onChange={e => setSettings(s => ({ ...s, llmContext: { ...(s.llmContext ?? {}), [key]: e.target.checked } }))}
        />
        {label}
      </label>
    ))}
  </div>
  <FieldHint text="Tăng context giúp bot nhớ việc khách vừa làm, nhưng prompt sẽ dài hơn và có thể chậm hơn với LLM offline." />
</div>

            <div className="space-y-1.5">
  <Label title="Múi giờ dùng cho ngày giờ trong bot.">Timezone khách sạn</Label>
  <select
    value={settings.timezone ?? 'Asia/Ho_Chi_Minh'}
    onChange={e => setSettings(s => ({ ...s, timezone: e.target.value }))}
    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
  >
    {TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
  </select>
  <FieldHint text="Dùng cho giờ/ngày tháng trong bot. Ví dụ: Asia/Ho_Chi_Minh." />
</div>

<div className="space-y-1.5">
  <Label title="Chọn địa điểm gần đúng của khách sạn để weather ổn định hơn.">Địa điểm thời tiết</Label>
  <select
    value={settings.weatherLocation ?? 'Ho Chi Minh City'}
    onChange={e => setSettings(s => ({ ...s, weatherLocation: e.target.value }))}
    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
  >
    {WEATHER_LOCATIONS.map(loc => <option key={loc} value={loc}>{loc}</option>)}
  </select>
  <FieldHint text="Từ khóa để bot lấy weather live. Nếu có lat/lng thì tọa độ sẽ được ưu tiên trước." />
</div>

             <div className="grid grid-cols-2 gap-4">
  <div className="space-y-1.5">
    <Label title="Vĩ độ của khách sạn. Có thể lấy từ Google Maps.">Latitude</Label>
    <Input
      value={settings.weatherLat ?? settings.latitude ?? ''}
      onChange={e => setSettings(s => ({ ...s, weatherLat: e.target.value }))}
      placeholder="10.7769"
    />
  </div>
  <div className="space-y-1.5">
    <Label title="Kinh độ của khách sạn. Có thể lấy từ Google Maps.">Longitude</Label>
    <Input
      value={settings.weatherLng ?? settings.longitude ?? ''}
      onChange={e => setSettings(s => ({ ...s, weatherLng: e.target.value }))}
      placeholder="106.7009"
    />
  </div>
</div>

<div className="space-y-1.5">
  <Label title="Nội dung dự phòng nếu API thời tiết không truy cập được.">Ghi chú thời tiết dự phòng</Label>
  <textarea
    value={settings.weatherSummary ?? settings.weatherNote ?? ''}
    onChange={e => setSettings(s => ({ ...s, weatherSummary: e.target.value }))}
    rows={3}
    placeholder="Nếu không có weather API, bot sẽ dùng nội dung này..."
    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
  />
  <FieldHint text="Dùng khi không có weather live hoặc muốn chốt một thông báo cố định." />
</div>

<div className="space-y-3">
  <div>
    <Label title="Tỷ giá nội bộ để fallback khi API live lỗi hoặc hotel muốn cố định tỷ giá.">FX nội bộ</Label>
    <FieldHint text="Nhập theo cặp tiền, ví dụ USD_VND = 25500. Tỷ giá này sẽ được ưu tiên trước khi gọi API live." />
  </div>
  <div className="space-y-3">
    {fxRows.map((row, index) => (
      <div key={`${row.pair}-${index}`} className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <Input
          value={row.pair}
          onChange={e => setFxRows(prev => prev.map((item, rowIndex) => rowIndex === index ? { ...item, pair: e.target.value } : item))}
          placeholder="USD_VND"
        />
        <Input
          value={row.rate}
          onChange={e => setFxRows(prev => prev.map((item, rowIndex) => rowIndex === index ? { ...item, rate: e.target.value } : item))}
          placeholder="25500"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setFxRows(prev => prev.filter((_, rowIndex) => rowIndex !== index))}
        >
          <Trash2 className="w-4 h-4 text-red-500" />
        </Button>
      </div>
    ))}
  </div>
  <Button
    type="button"
    variant="ghost"
    onClick={() => setFxRows(prev => [...prev, { pair: '', rate: '' }])}
  >
    <Plus className="w-4 h-4" /> Thêm tỷ giá
  </Button>
</div>

              <div className="space-y-4">
                <ConfigBlocksEditor blocks={configBlocks} onChange={setConfigBlocks} />
              </div>

              <div className="space-y-4">
                <LiveApiRegistryEditor
                  rules={liveApis}
                  hotelName={hotel?.name}
                  hotelId={hotel?.slug}
                  onChange={setLiveApis}
                />
              </div>

              <Button type="submit" loading={saving}>Lưu cài đặt</Button>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === 'services' && (
        <Card>
          <CardHeader><CardTitle>Dịch vụ khách sạn</CardTitle></CardHeader>
          <CardContent>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const validationError = validateServiceLocalizedContent(services);
                if (validationError) {
                  setToast({ msg: validationError, type: 'error' });
                  return;
                }
                setSaving(true);
                try {
                  const existingIds = new Set(services.filter(service => !service.id.startsWith('service-')).map(service => service.id));
                  const created = await Promise.all(
                    services.map(service => (
                      service.id.startsWith('service-')
                        ? hotelApi.createService(slug, service).then(res => res.data)
                        : hotelApi.updateService(slug, service.id, service).then(res => res.data)
                    )),
                  );
                  const stored = created.filter(Boolean);
                  setServices(stored.length > 0 ? stored : services);
                  const refreshed = await hotelApi.listServices(slug);
                  setServices(Array.isArray(refreshed.data) ? refreshed.data : []);
                  setToast({ msg: 'Lưu dịch vụ thành công', type: 'success' });
                } catch {
                  setToast({ msg: 'Lỗi lưu dịch vụ', type: 'error' });
                } finally {
                  setSaving(false);
                }
              }}
              className="space-y-5"
            >
              <ServiceRegistryEditor
                services={services}
                hotelName={hotel?.name}
                hotelId={hotel?.slug}
                serviceCatalogs={serviceCatalogs}
                departmentOptions={departmentOptions}
                onChange={setServices}
                onSaveService={saveSingleService}
                onDeleteService={deleteSingleService}
                savingServiceId={savingServiceId}
                onImportError={message => setToast({ msg: message, type: 'error' })}
              />
              <Button type="submit" loading={saving}>Lưu dịch vụ</Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* {tab === 'service-submissions' && (
        <Card>
          <CardHeader><CardTitle>Submissions dịch vụ</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <select
                value={submissionServiceId}
                onChange={e => setSubmissionServiceId(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Tất cả dịch vụ</option>
                  {services.map(service => (
                    <option key={service.id} value={service.id}>{pickLocalizedText(service.name) || service.serviceKey}</option>
                  ))}
              </select>
              <Button
                type="button"
                variant="ghost"
                onClick={async () => {
                  const res = await hotelApi.serviceSubmissions(slug, submissionServiceId || undefined);
                  setServiceSubmissions(Array.isArray(res.data) ? res.data : []);
                }}
              >
                Làm mới
              </Button>
            </div>
            {serviceSubmissions.length === 0 ? (
              <Empty message="Chưa có submissions nào" />
            ) : (
              <div className="space-y-3">
                {serviceSubmissions.map(submission => (
                  <div key={submission.id} className="rounded-xl border border-gray-200 p-4 bg-white">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-gray-900">{pickLocalizedText(submission.service?.name) || submission.serviceId}</p>
                        <p className="text-xs text-gray-500">
                          {submission.status} · {formatDate(submission.createdAt)}
                        </p>
                      </div>
                      <Badge variant="gray">{submission.sessionId ?? 'no-session'}</Badge>
                    </div>
                    <pre className="mt-3 text-xs bg-gray-50 rounded-lg p-3 overflow-x-auto text-gray-700">
                      {JSON.stringify(submission.payload ?? {}, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )} */}

      {viewApiKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-gray-900">Chi tiết API key</p>
                <p className="text-xs text-gray-500">{viewApiKey.label}</p>
              </div>
              <button onClick={() => setViewApiKey(null)} className="p-2 rounded-lg hover:bg-gray-100 text-gray-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-xs text-gray-500">Nhãn</p>
                  <p className="mt-1 text-sm font-medium text-gray-900">{viewApiKey.label}</p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-xs text-gray-500">Loại</p>
                  <p className="mt-1 text-sm font-medium text-gray-900">{viewApiKey.type ?? 'tablet'}</p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-xs text-gray-500">Bộ phận</p>
                  <p className="mt-1 text-sm font-medium text-gray-900">
                    {departmentOptions.find(option => option.value === (viewApiKey.department ?? 'all'))?.label ?? viewApiKey.department ?? 'all'}
                  </p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-xs text-gray-500">Trạng thái</p>
                  <p className="mt-1 text-sm font-medium text-gray-900">{viewApiKey.isActive ? 'Hoạt động' : 'Đã thu hồi'}</p>
                </div>
                <div className="rounded-lg bg-gray-50 p-3">
                  <p className="text-xs text-gray-500">Lần dùng cuối</p>
                  <p className="mt-1 text-sm font-medium text-gray-900">{viewApiKey.lastUsedAt ? formatDate(viewApiKey.lastUsedAt) : '—'}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-1">API Key</p>
                <div className="flex items-center gap-2 rounded-lg bg-gray-50 p-3">
                  <code className="flex-1 break-all text-xs text-gray-700">{viewApiKey.key}</code>
                  <Button variant="outline" size="sm" onClick={() => copyKey(viewApiKey.key)}>
                    <Copy className="w-4 h-4" /> Copy
                  </Button>
                </div>
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-2">Ngữ cảnh phòng/bàn</p>
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-3 text-sm">
                  <div>
                    <p className="text-xs text-gray-500">Loại vị trí</p>
                    <p className="font-medium text-gray-900">{API_KEY_LOCATION_OPTIONS.find(option => option.value === (viewApiKey.context?.locationType ?? ''))?.label ?? 'Không gán vị trí'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Tên hiển thị</p>
                    <p className="font-medium text-gray-900">{viewApiKey.context?.displayLabel || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Số phòng</p>
                    <p className="font-medium text-gray-900">{viewApiKey.context?.roomNumber || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Mã bàn</p>
                    <p className="font-medium text-gray-900">{viewApiKey.context?.tableCode || '—'}</p>
                  </div>
                </div>
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-2">Scopes</p>
                <div className="flex flex-wrap gap-1.5">
                  {(viewApiKey.scopes ?? []).map(scope => (
                    <span key={scope} className="rounded bg-gray-100 px-2 py-1 text-xs font-mono text-gray-700">{scope}</span>
                  ))}
                </div>
              </div>
              <pre className="max-h-64 overflow-auto rounded-lg bg-gray-50 p-3 text-xs text-gray-700">{JSON.stringify(viewApiKey, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}

      {editApiKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-xl bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-gray-900">Sửa API key</p>
                <p className="text-xs text-gray-500">Chỉ sửa nhãn, loại và quyền; giá trị key không đổi.</p>
              </div>
              <button onClick={() => setEditApiKey(null)} className="p-2 rounded-lg hover:bg-gray-100 text-gray-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4 overflow-y-auto p-5">
              <div className="space-y-1.5">
                <Label>Nhãn</Label>
                <Input value={editApiKeyForm.label} onChange={e => setEditApiKeyForm(f => ({ ...f, label: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Loại API key</Label>
                <select
                  value={editApiKeyForm.type}
                  onChange={e => setEditApiKeyType(e.target.value as ApiKeyType)}
                  className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {API_KEY_TYPE_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <p className="text-xs text-gray-400">
                  {API_KEY_TYPE_OPTIONS.find(option => option.value === editApiKeyForm.type)?.description}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Bộ phận phụ trách</Label>
                <select
                  value={editApiKeyForm.department}
                  onChange={e => setEditApiKeyForm(form => ({ ...form, department: e.target.value as StaffDepartment }))}
                  className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {departmentOptions.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <p className="text-xs text-gray-400">Staff Inbox sẽ dùng bộ phận này để lọc việc mặc định cho thiết bị/quầy.</p>
              </div>
              <div className="space-y-2 rounded-lg border border-gray-100 bg-gray-50 p-3">
                <Label>Ngữ cảnh phòng/bàn</Label>
                <select
                  value={editApiKeyForm.context.locationType}
                  onChange={e => setEditApiKeyForm(form => ({ ...form, context: { ...form.context, locationType: e.target.value as ApiKeyContextForm['locationType'] } }))}
                  className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {API_KEY_LOCATION_OPTIONS.map(option => (
                    <option key={option.value || 'none'} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <Input value={editApiKeyForm.context.roomNumber} onChange={e => setEditApiKeyForm(form => ({ ...form, context: { ...form.context, roomNumber: e.target.value } }))} placeholder="Số phòng" />
                  <Input value={editApiKeyForm.context.tableCode} onChange={e => setEditApiKeyForm(form => ({ ...form, context: { ...form.context, tableCode: e.target.value } }))} placeholder="Mã bàn" />
                  <Input value={editApiKeyForm.context.displayLabel} onChange={e => setEditApiKeyForm(form => ({ ...form, context: { ...form.context, displayLabel: e.target.value } }))} placeholder="Tên hiển thị" />
                </div>
                <p className="text-xs text-gray-400">Dùng để tự điền số phòng/mã bàn cho form dịch vụ và food-order.</p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Quyền API key</Label>
                  <button
                    type="button"
                    onClick={() => setEditApiKeyType(editApiKeyForm.type)}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                  >
                    Reset theo loại
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {API_KEY_SCOPE_OPTIONS.map(scope => (
                    <label key={scope.value} className="flex items-start gap-3 rounded-lg border border-gray-200 px-3 py-2.5 hover:bg-gray-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editApiKeyForm.scopes.includes(scope.value)}
                        onChange={() => toggleEditApiKeyScope(scope.value)}
                        className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        <span className="block text-sm font-medium text-gray-800">{scope.label}</span>
                        <span className="block text-xs text-gray-400">{scope.description}</span>
                        <code className="mt-1 inline-block rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">{scope.value}</code>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => setEditApiKey(null)} disabled={savingApiKey}>Hủy</Button>
                <Button size="sm" onClick={saveApiKeyEdit} loading={savingApiKey}>
                  <Save className="w-4 h-4" /> Lưu thay đổi
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

