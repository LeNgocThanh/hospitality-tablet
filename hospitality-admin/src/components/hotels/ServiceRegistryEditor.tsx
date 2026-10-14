import { useState } from 'react';
import { Button, Input, Label, Badge } from '@/components/ui';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LocalizedText, ServiceCatalog, ServiceField, ServiceRegistry } from '@/types';

type Props = {
  services: ServiceRegistry[];
  hotelName?: string;
  hotelId?: string;
  serviceCatalogs?: ServiceCatalog[];
  departmentOptions?: Array<{ value: string; label: string }>;
  onChange: (services: ServiceRegistry[]) => void;
  onSaveService?: (service: ServiceRegistry, index: number) => Promise<void> | void;
  onDeleteService?: (service: ServiceRegistry, index: number) => Promise<void> | void;
  savingServiceId?: string | null;
  onImportError?: (message: string) => void;
};

const SERVICE_LANGS = ['vi', 'en', 'zh', 'ja', 'ko'] as const;
const FIELD_TYPES: ServiceField['type'][] = ['text', 'number', 'select', 'date', 'time', 'textarea', 'phone', 'email'];
type ServicePlaybookStep = { key: string; label: string };
type ServicePlaybook = {
  summary?: string;
  checklist?: ServicePlaybookStep[];
  warnings?: string[];
  completionNoteTemplate?: string;
};
const FIELD_ROLES: Array<{ value: NonNullable<ServiceField['role']> | ''; label: string }> = [
  { value: '', label: 'Không gán role' },
  { value: 'guest_name', label: 'Tên khách' },
  { value: 'room_number', label: 'Số phòng' },
  { value: 'guest_phone', label: 'Số điện thoại' },
  { value: 'service_date', label: 'Ngày phục vụ' },
  { value: 'service_time', label: 'Giờ phục vụ' },
  { value: 'guest_note', label: 'Ghi chú' },
  { value: 'quantity', label: 'Số lượng' },
];

function toLocalizedMap(value: LocalizedText | undefined): Record<string, string> {
  if (!value) return {};
  if (typeof value === 'string') {
    return SERVICE_LANGS.reduce<Record<string, string>>((acc, lang) => {
      acc[lang] = value;
      return acc;
    }, {});
  }
  return { ...value };
}

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function normalizeDepartmentKeys(service: Partial<ServiceRegistry>): string[] {
  const values = [
    ...(Array.isArray(service.departmentKeys) ? service.departmentKeys : []),
    ...(service.departmentKey ? [service.departmentKey] : []),
  ];
  return Array.from(new Set(values.map(item => String(item).trim()).filter(item => item && item !== 'all')));
}

function createServiceTemplate(hotelId = ''): ServiceRegistry {
  return {
    id: `service-${Date.now()}`,
    hotelId,
    serviceKey: 'new_service',
    name: { vi: 'Dịch vụ mới', en: 'New service' },
    description: { vi: '', en: '' },
    enabled: true,
    priority: 1,
    triggers: [],
    cta: { type: 'form', label: { vi: 'Mở form', en: 'Open form' }, icon: '🔗' },
    formSchema: [
      { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
    ],
    endpoint: { type: 'webhook', url: '', method: 'POST' },
    fallbackText: { vi: 'Mình chưa mở được form dịch vụ này.', en: 'I cannot open this service form yet.' },
    metadata: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function ensureLocalizedText(value: LocalizedText | undefined, fallback: string): Record<string, string> {
  const current = toLocalizedMap(value);
  if (Object.keys(current).length > 0) return current;
  return SERVICE_LANGS.reduce<Record<string, string>>((acc, lang) => {
    acc[lang] = fallback;
    return acc;
  }, {});
}

function normalizePlaybook(value: any): ServicePlaybook {
  const playbook = value && typeof value === 'object' ? value as ServicePlaybook : {};
  return {
    summary: playbook.summary ?? '',
    checklist: Array.isArray(playbook.checklist) ? playbook.checklist : [],
    warnings: Array.isArray(playbook.warnings) ? playbook.warnings : [],
    completionNoteTemplate: playbook.completionNoteTemplate ?? '',
  };
}

function cleanPlaybook(value: ServicePlaybook): ServicePlaybook | undefined {
  const checklist = (value.checklist ?? [])
    .map(item => ({ key: item.key.trim(), label: item.label.trim() }))
    .filter(item => item.key || item.label);
  const warnings = (value.warnings ?? []).map(item => item.trim()).filter(Boolean);
  const summary = value.summary?.trim() ?? '';
  const completionNoteTemplate = value.completionNoteTemplate?.trim() ?? '';
  if (!summary && !checklist.length && !warnings.length && !completionNoteTemplate) return undefined;
  return { summary, checklist, warnings, completionNoteTemplate };
}

function LocalizedTextEditor({
  label,
  value,
  onChange,
  multiline = false,
  placeholder,
}: {
  label: string;
  value?: LocalizedText;
  onChange: (value: Record<string, string>) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const current = toLocalizedMap(value);
  const update = (lang: string, next: string) => onChange({ ...current, [lang]: next });

  return (
    <div className="space-y-2">
      <Label className="text-xs">{label}</Label>
      <div className={multiline ? 'space-y-2' : 'grid grid-cols-1 md:grid-cols-2 gap-2'}>
        {SERVICE_LANGS.map(lang => multiline ? (
          <textarea
            key={lang}
            value={current[lang] ?? ''}
            onChange={event => update(lang, event.target.value)}
            placeholder={placeholder ? `${placeholder} (${lang.toUpperCase()})` : lang.toUpperCase()}
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
          />
        ) : (
          <Input
            key={lang}
            value={current[lang] ?? ''}
            onChange={event => update(lang, event.target.value)}
            placeholder={placeholder ? `${placeholder} (${lang.toUpperCase()})` : lang.toUpperCase()}
          />
        ))}
      </div>
    </div>
  );
}

function DepartmentQuickPicker({
  value,
  options,
  onChange,
}: {
  value: string[];
  options: Array<{ value: string; label: string }>;
  onChange: (value: string[]) => void;
}) {
  const usableOptions = options.filter(item => item.value !== 'all');
  const selected = value.filter(item => usableOptions.some(option => option.value === item));
  const selectedLabels = selected.map(key => usableOptions.find(item => item.value === key)?.label ?? key).join(', ');

  function toggle(key: string) {
    onChange(selected.includes(key) ? selected.filter(item => item !== key) : [...selected, key]);
  }

  return (
    <details className="relative">
      <summary className="flex h-8 cursor-pointer list-none items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50">
        <span>Bộ phận</span>
        <Badge variant={selected.length ? 'default' : 'gray'}>{selected.length ? selected.length : 'All only'}</Badge>
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-xl">
        <p className="mb-2 text-xs text-gray-500">
          {selected.length ? selectedLabels : 'Chưa gán bộ phận: chỉ hiển thị khi chọn Tất cả bộ phận.'}
        </p>
        <div className="max-h-64 space-y-1 overflow-auto">
          {usableOptions.map(option => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50">
              <input type="checkbox" checked={selected.includes(option.value)} onChange={() => toggle(option.value)} />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        <div className="mt-3 flex justify-end">
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>Bỏ gán</Button>
        </div>
      </div>
    </details>
  );
}

export function ServiceRegistryEditor({
  services,
  hotelName,
  hotelId,
  serviceCatalogs = [],
  departmentOptions = [],
  onChange,
  onSaveService,
  onDeleteService,
  savingServiceId,
  onImportError,
}: Props) {
  const [collapsedServices, setCollapsedServices] = useState<Record<string, boolean>>({});
  const [triggerDrafts, setTriggerDrafts] = useState<Record<string, string>>({});
  const [selectedCatalogKey, setSelectedCatalogKey] = useState('');

  function isServiceCollapsed(service: ServiceRegistry) {
    return collapsedServices[service.id] ?? false;
  }

  function toggleServiceCollapsed(service: ServiceRegistry) {
    setCollapsedServices(prev => ({ ...prev, [service.id]: !(prev[service.id] ?? false) }));
  }

  function updateService(index: number, patch: Partial<ServiceRegistry>) {
    onChange(services.map((service, serviceIndex) => (serviceIndex === index ? { ...service, ...patch } : service)));
  }

  function moveService(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= services.length) return;
    const next = [...services];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    onChange(next.map((service, serviceIndex) => ({ ...service, priority: serviceIndex + 1 })));
  }

  function serviceFromCatalog(catalog: ServiceCatalog): ServiceRegistry {
    const departmentKeys = catalog.departmentKeys?.length ? catalog.departmentKeys : (catalog.departmentKey ? [catalog.departmentKey] : []);
    return {
      ...createServiceTemplate(hotelId ?? ''),
      serviceKey: catalog.serviceKey,
      catalogKey: catalog.serviceKey,
      statusWorkflowKey: catalog.statusWorkflowKey ?? 'service_submission',
      departmentKey: departmentKeys[0],
      departmentKeys,
      name: catalog.name,
      description: catalog.description ?? { vi: '', en: '' },
      priority: services.length + 1,
      triggers: catalog.defaultTriggers ?? [],
      cta: catalog.defaultCta ?? { type: 'form', label: { vi: 'Mở form', en: 'Open form' }, icon: catalog.icon ?? '🔗' },
      formSchema: catalog.defaultFormSchema ?? [],
      fallbackText: { vi: 'Mình chưa mở được form dịch vụ này.', en: 'I cannot open this service form yet.' },
      metadata: catalog.defaultMetadata ?? {},
    };
  }

  function addService() {
    const catalog = serviceCatalogs.find(item => item.serviceKey === selectedCatalogKey);
    onChange([
      ...services,
      catalog ? serviceFromCatalog(catalog) : { ...createServiceTemplate(hotelId ?? ''), priority: services.length + 1 },
    ]);
    setSelectedCatalogKey('');
  }

  function normalizeImportedService(value: unknown, fallback: ServiceRegistry): ServiceRegistry {
    const imported = value && typeof value === 'object' ? value as Partial<ServiceRegistry> : {};
    const importedDepartmentKeys = normalizeDepartmentKeys(imported);
    const fallbackDepartmentKeys = normalizeDepartmentKeys(fallback);
    const departmentKeys = importedDepartmentKeys.length ? importedDepartmentKeys : fallbackDepartmentKeys;
    return {
      ...fallback,
      ...imported,
      id: imported.id || fallback.id,
      hotelId: hotelId ?? imported.hotelId ?? fallback.hotelId,
      serviceKey: imported.serviceKey || fallback.serviceKey,
      name: imported.name || fallback.name,
      enabled: typeof imported.enabled === 'boolean' ? imported.enabled : fallback.enabled,
      priority: typeof imported.priority === 'number' ? imported.priority : fallback.priority,
      triggers: Array.isArray(imported.triggers) ? imported.triggers : fallback.triggers,
      formSchema: Array.isArray(imported.formSchema) ? imported.formSchema : fallback.formSchema,
      departmentKeys,
      departmentKey: departmentKeys[0],
      updatedAt: new Date().toISOString(),
    };
  }

  function importServiceJson(index: number, file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const nextService = normalizeImportedService(JSON.parse(String(reader.result || '{}')), services[index]);
        onChange(services.map((service, serviceIndex) => serviceIndex === index ? nextService : service));
      } catch {
        onImportError?.('File JSON không hợp lệ. Vui lòng kiểm tra lại cấu trúc.');
      }
    };
    reader.onerror = () => onImportError?.('Không đọc được file JSON. Vui lòng thử lại.');
    reader.readAsText(file);
  }

  function downloadServiceTemplate(service?: ServiceRegistry) {
    const template = service ?? createServiceTemplate(hotelId ?? '');
    const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${template.serviceKey || 'service'}-template.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function removeService(index: number) {
    const service = services[index];
    if (!service) return;
    if (!service.id.startsWith('service-') && onDeleteService) {
      await onDeleteService(service, index);
      return;
    }
    onChange(services.filter((_, serviceIndex) => serviceIndex !== index));
  }

  function updateTriggers(index: number, value: string) {
    const service = services[index];
    setTriggerDrafts(prev => ({ ...prev, [service.id]: value }));
    updateService(index, {
      triggers: value.split(/[,;\n]/g).map(item => item.trim()).filter(Boolean),
    });
  }

  function triggerText(service: ServiceRegistry) {
    return triggerDrafts[service.id] ?? (service.triggers ?? []).join('\n');
  }

  function updateField(serviceIndex: number, fieldIndex: number, patch: Partial<ServiceField>) {
    const service = services[serviceIndex];
    const nextFields = [...(service.formSchema ?? [])];
    nextFields[fieldIndex] = { ...nextFields[fieldIndex], ...patch };
    updateService(serviceIndex, { formSchema: nextFields });
  }

  function updateServiceSla(index: number, patch: Record<string, any>) {
    const service = services[index];
    updateService(index, {
      metadata: {
        ...(service.metadata ?? {}),
        sla: {
          ...(service.metadata?.sla ?? {}),
          ...patch,
        },
      },
    });
  }

  function updateServicePlaybook(index: number, patch: Partial<ServicePlaybook>) {
    const service = services[index];
    const current = normalizePlaybook(service.metadata?.playbook);
    const nextPlaybook = cleanPlaybook({ ...current, ...patch });
    const metadata = { ...(service.metadata ?? {}) };
    if (nextPlaybook) metadata.playbook = nextPlaybook;
    else delete metadata.playbook;
    updateService(index, { metadata });
  }

  function updatePlaybookStep(serviceIndex: number, stepIndex: number, patch: Partial<ServicePlaybookStep>) {
    const service = services[serviceIndex];
    const playbook = normalizePlaybook(service.metadata?.playbook);
    const checklist = [...(playbook.checklist ?? [])];
    checklist[stepIndex] = { ...(checklist[stepIndex] ?? { key: '', label: '' }), ...patch };
    updateServicePlaybook(serviceIndex, { checklist });
  }

  function addPlaybookStep(serviceIndex: number) {
    const service = services[serviceIndex];
    const playbook = normalizePlaybook(service.metadata?.playbook);
    updateServicePlaybook(serviceIndex, {
      checklist: [...(playbook.checklist ?? []), { key: `step_${Date.now()}`, label: '' }],
    });
  }

  function removePlaybookStep(serviceIndex: number, stepIndex: number) {
    const service = services[serviceIndex];
    const playbook = normalizePlaybook(service.metadata?.playbook);
    const checklist = [...(playbook.checklist ?? [])];
    checklist.splice(stepIndex, 1);
    updateServicePlaybook(serviceIndex, { checklist });
  }

  function updateFieldType(serviceIndex: number, fieldIndex: number, type: ServiceField['type']) {
    const service = services[serviceIndex];
    const field = service.formSchema?.[fieldIndex];
    const patch: Partial<ServiceField> = { type };
    if (type === 'select' && !(field?.options?.length)) {
      patch.options = [
        { value: 'option_1', label: { vi: 'Lựa chọn 1', en: 'Option 1' } },
        { value: 'option_2', label: { vi: 'Lựa chọn 2', en: 'Option 2' } },
      ];
    }
    updateField(serviceIndex, fieldIndex, patch);
  }

  function updateSelectOption(
    serviceIndex: number,
    fieldIndex: number,
    optionIndex: number,
    patch: { value?: string; label?: Record<string, string> },
  ) {
    const service = services[serviceIndex];
    const currentField = service.formSchema?.[fieldIndex];
    const nextOptions = [...(currentField?.options ?? [])];
    const currentOption = nextOptions[optionIndex];
    const normalized = typeof currentOption === 'string'
      ? { value: currentOption, label: { vi: currentOption, en: currentOption } }
      : { ...currentOption };
    nextOptions[optionIndex] = {
      value: patch.value ?? normalized.value,
      label: patch.label ?? ensureLocalizedText(normalized.label, normalized.value),
    };
    updateField(serviceIndex, fieldIndex, { options: nextOptions });
  }

  function addSelectOption(serviceIndex: number, fieldIndex: number) {
    const service = services[serviceIndex];
    const currentField = service.formSchema?.[fieldIndex];
    updateField(serviceIndex, fieldIndex, {
      options: [...(currentField?.options ?? []), { value: '', label: { vi: '', en: '' } }],
    });
  }

  function removeSelectOption(serviceIndex: number, fieldIndex: number, optionIndex: number) {
    const service = services[serviceIndex];
    const currentField = service.formSchema?.[fieldIndex];
    const nextOptions = [...(currentField?.options ?? [])];
    nextOptions.splice(optionIndex, 1);
    updateField(serviceIndex, fieldIndex, { options: nextOptions });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Service Registry</h3>
            <p className="text-sm text-gray-500">Cấu hình dịch vụ theo khách sạn với form động, trigger và endpoint.</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={selectedCatalogKey}
              onChange={event => setSelectedCatalogKey(event.target.value)}
              className="h-9 min-w-[260px] rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Chọn dịch vụ chuẩn...</option>
              {serviceCatalogs.map(catalog => (
                <option key={catalog.serviceKey} value={catalog.serviceKey}>
                  {catalog.icon ? `${catalog.icon} ` : ''}{pickLocalizedText(catalog.name) || catalog.serviceKey}
                </option>
              ))}
            </select>
            <Button type="button" onClick={addService}>
              <Plus className="w-4 h-4" /> {selectedCatalogKey ? 'Thêm từ catalog' : 'Thêm dịch vụ'}
            </Button>
          </div>
        </div>
        <p className="text-xs text-gray-500">
          Khuyến nghị: tạo dịch vụ từ catalog chuẩn để filter, báo cáo và audit thống nhất giữa nhiều khách sạn.
        </p>
      </div>

      {hotelName || hotelId ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          Áp dụng cho: <span className="font-medium">{hotelName ?? hotelId}</span>
          {hotelName && hotelId ? <span className="text-indigo-700"> · {hotelId}</span> : null}
        </div>
      ) : null}

      <div className="space-y-4">
        {services.map((service, index) => (
          <div key={service.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex flex-col gap-1 pt-1 text-gray-400">
                <button type="button" onClick={() => moveService(index, -1)} className="hover:text-gray-700"><ArrowUp className="w-4 h-4" /></button>
                <GripVertical className="w-4 h-4" />
                <button type="button" onClick={() => moveService(index, 1)} className="hover:text-gray-700"><ArrowDown className="w-4 h-4" /></button>
              </div>

              <div className="flex-1 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button type="button" onClick={() => toggleServiceCollapsed(service)} className="flex min-w-0 items-center gap-2 text-left">
                    {isServiceCollapsed(service) ? <ChevronRight className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
                    <span className="min-w-0">
                      <span className="block font-semibold text-gray-900 truncate">{pickLocalizedText(service.name) || service.serviceKey}</span>
                      <span className="block text-xs text-gray-500 truncate">
                        {service.serviceKey} · {(service.formSchema ?? []).length} fields · {(service.triggers ?? []).length} triggers
                      </span>
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <DepartmentQuickPicker
                      value={normalizeDepartmentKeys(service)}
                      options={departmentOptions}
                      onChange={departmentKeys => updateService(index, { departmentKeys, departmentKey: departmentKeys[0] })}
                    />
                    <Button type="button" variant="success" size="sm" loading={savingServiceId === service.id} onClick={() => onSaveService?.(service, index)} disabled={!onSaveService}>
                      <Save className="w-4 h-4" /> Lưu riêng
                    </Button>
                    <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50">
                      <Upload className="w-4 h-4" /> Import JSON
                      <input
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={event => {
                          importServiceJson(index, event.target.files?.[0]);
                          event.currentTarget.value = '';
                        }}
                      />
                    </label>
                    <Button type="button" variant="outline" size="sm" onClick={() => downloadServiceTemplate(service)}>
                      <Download className="w-4 h-4" /> Tải mẫu
                    </Button>
                    <Button type="button" variant={service.enabled ? 'outline' : 'ghost'} size="sm" onClick={() => updateService(index, { enabled: !service.enabled })}>
                      {service.enabled ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      {service.enabled ? 'Đang hiển thị' : 'Đang ẩn'}
                    </Button>
                    <Button type="button" variant="ghost" size="icon" onClick={() => removeService(index)}>
                      <Trash2 className="w-4 h-4 text-red-500" />
                    </Button>
                  </div>
                </div>

                {!isServiceCollapsed(service) && (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div className="md:col-span-2">
                        <LocalizedTextEditor label="Tên dịch vụ" value={service.name} onChange={value => updateService(index, { name: value })} placeholder="Tên dịch vụ" />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Service key</Label>
                        <Input value={service.serviceKey} onChange={event => updateService(index, { serviceKey: event.target.value })} />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Ưu tiên</Label>
                        <Input type="number" value={service.priority ?? 0} onChange={event => updateService(index, { priority: Number(event.target.value) })} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <LocalizedTextEditor label="Mô tả" value={service.description} onChange={value => updateService(index, { description: value })} placeholder="Mô tả" multiline />
                      <div className="space-y-1.5">
                        <Label>Triggers</Label>
                        <textarea
                          value={triggerText(service)}
                          onChange={event => updateTriggers(index, event.target.value)}
                          onBlur={() => setTriggerDrafts(prev => ({ ...prev, [service.id]: (services[index].triggers ?? []).join('\n') }))}
                          placeholder={'spa\nđặt spa\nairport pickup'}
                          rows={5}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                        />
                        <p className="text-xs text-gray-500">Nhập nhiều trigger, mỗi trigger có thể là một từ hoặc một cụm từ, ngăn cách bằng dấu phẩy hoặc xuống dòng.</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label>CTA label VI</Label>
                        <Input
                          value={service.cta?.label?.vi ?? ''}
                          onChange={event => updateService(index, {
                            cta: { ...(service.cta ?? {}), label: { ...(service.cta?.label ?? {}), vi: event.target.value } },
                          })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>CTA label EN</Label>
                        <Input
                          value={service.cta?.label?.en ?? ''}
                          onChange={event => updateService(index, {
                            cta: { ...(service.cta ?? {}), label: { ...(service.cta?.label ?? {}), en: event.target.value } },
                          })}
                        />
                      </div>
                    </div>

                    <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-4 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">SLA & vận hành</p>
                          <p className="text-xs text-gray-600 mt-1">Cấu hình thời gian cần phản hồi, cảnh báo trước giờ phục vụ và quyền hủy của khách.</p>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-gray-700">
                          <input type="checkbox" checked={service.metadata?.sla?.enabled !== false} onChange={event => updateServiceSla(index, { enabled: event.target.checked })} />
                          Bật SLA
                        </label>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                        {[
                          ['Phản hồi trong (phút)', 'responseDueMin', 'VD: 5'],
                          ['Cảnh báo trước giờ PV', 'warningBeforeServiceMin', 'VD: 30'],
                          ['Khẩn cấp trước (phút)', 'urgentBeforeServiceMin', 'VD: 10'],
                          ['Quá hạn sau (phút)', 'overdueAfterServiceMin', 'VD: 0'],
                        ].map(([label, key, placeholder]) => (
                          <div key={key} className="space-y-1.5">
                            <Label className="text-xs">{label}</Label>
                            <Input
                              type="number"
                              min={0}
                              value={service.metadata?.sla?.[key] ?? ''}
                              placeholder={placeholder}
                              onChange={event => updateServiceSla(index, { [key]: event.target.value === '' ? undefined : Number(event.target.value) })}
                            />
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2 text-xs text-gray-700">
                          <input type="checkbox" checked={service.metadata?.sla?.allowGuestCancelBeforeAck !== false} onChange={event => updateServiceSla(index, { allowGuestCancelBeforeAck: event.target.checked })} />
                          Cho khách hủy khi mới gửi
                        </label>
                        <label className="flex items-center gap-2 text-xs text-gray-700">
                          <input type="checkbox" checked={service.metadata?.sla?.showToGuest !== false} onChange={event => updateServiceSla(index, { showToGuest: event.target.checked })} />
                          Hiển thị trong yêu cầu của khách
                        </label>
                      </div>
                    </div>

                    {(() => {
                      const playbook = normalizePlaybook(service.metadata?.playbook);
                      return (
                        <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4 space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-gray-900">Playbook xử lý</p>
                              <p className="mt-1 text-xs text-gray-600">Addon không bắt buộc: hướng dẫn nhanh cho nhân viên khi xử lý dịch vụ này.</p>
                            </div>
                            {service.metadata?.playbook && (
                              <Button type="button" variant="ghost" size="sm" onClick={() => updateServicePlaybook(index, { summary: '', checklist: [], warnings: [], completionNoteTemplate: '' })}>
                                Xóa playbook
                              </Button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                              <Label>Tóm tắt quy trình</Label>
                              <textarea
                                value={playbook.summary ?? ''}
                                onChange={event => updateServicePlaybook(index, { summary: event.target.value })}
                                placeholder="VD: Xác nhận phòng, thời gian khách muốn phục vụ và cập nhật trạng thái sau khi hoàn tất."
                                rows={4}
                                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label>Mẫu ghi chú khi hoàn tất</Label>
                              <textarea
                                value={playbook.completionNoteTemplate ?? ''}
                                onChange={event => updateServicePlaybook(index, { completionNoteTemplate: event.target.value })}
                                placeholder="VD: Đã hoàn tất lúc ... bởi ..."
                                rows={4}
                                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-sm font-semibold text-gray-900">Checklist</p>
                                <p className="text-xs text-gray-500">Nhập từng bước bằng key và nội dung dễ hiểu cho nhân viên.</p>
                              </div>
                              <Button type="button" variant="ghost" size="sm" onClick={() => addPlaybookStep(index)}>
                                <Plus className="w-4 h-4" /> Thêm bước
                              </Button>
                            </div>
                            <div className="space-y-2">
                              {(playbook.checklist ?? []).map((step, stepIndex) => (
                                <div key={`${service.id}-playbook-${stepIndex}`} className="grid grid-cols-1 md:grid-cols-[1fr_2fr_auto] gap-2">
                                  <Input value={step.key} onChange={event => updatePlaybookStep(index, stepIndex, { key: event.target.value })} placeholder="confirm_room" />
                                  <Input value={step.label} onChange={event => updatePlaybookStep(index, stepIndex, { label: event.target.value })} placeholder="Xác nhận số phòng" />
                                  <Button type="button" variant="ghost" size="icon" onClick={() => removePlaybookStep(index, stepIndex)}>
                                    <Trash2 className="w-4 h-4 text-red-500" />
                                  </Button>
                                </div>
                              ))}
                              {!playbook.checklist?.length && <p className="text-xs text-gray-500">Chưa có checklist. Có thể bỏ trống nếu dịch vụ không cần playbook.</p>}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label>Lưu ý vận hành</Label>
                            <textarea
                              value={(playbook.warnings ?? []).join('\n')}
                              onChange={event => updateServicePlaybook(index, { warnings: event.target.value.split('\n') })}
                              placeholder={'Không vào phòng nếu khách treo biển không làm phiền.\nNếu có đồ giá trị để lộ, báo supervisor.'}
                              rows={4}
                              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                            />
                            <p className="text-xs text-gray-500">Mỗi dòng là một lưu ý riêng.</p>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="rounded-2xl border border-gray-200 p-4 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">Form schema</p>
                          <p className="text-xs text-gray-500">Các field khách sẽ điền khi mở form dịch vụ.</p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => updateService(index, {
                            formSchema: [
                              ...(service.formSchema ?? []),
                              {
                                key: `field_${Date.now()}`,
                                label: { vi: 'Trường mới', en: 'New field' },
                                type: 'text',
                                required: false,
                                order: (service.formSchema?.length ?? 0) + 1,
                              },
                            ],
                          })}
                        >
                          <Plus className="w-4 h-4" /> Thêm field
                        </Button>
                      </div>

                      <div className="space-y-3">
                        {(service.formSchema ?? []).map((field, fieldIndex) => (
                          <div key={`${service.id}-${fieldIndex}`} className="rounded-xl border border-gray-100 p-3 space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
                              <Input className="md:col-span-1" value={field.key} onChange={event => updateField(index, fieldIndex, { key: event.target.value })} placeholder="key" />
                              <div className="md:col-span-2">
                                <LocalizedTextEditor label="Label" value={field.label} onChange={value => updateField(index, fieldIndex, { label: value })} placeholder="Label" />
                              </div>
                              <select
                                className="md:col-span-1 rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
                                value={field.type}
                                onChange={event => updateFieldType(index, fieldIndex, event.target.value as ServiceField['type'])}
                              >
                                {FIELD_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                              </select>
                              <div className="md:col-span-2">
                                <LocalizedTextEditor label="Placeholder" value={field.placeholder} onChange={value => updateField(index, fieldIndex, { placeholder: value })} placeholder="Placeholder" />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                              <div className="space-y-1.5">
                                <Label className="text-xs">Semantic role</Label>
                                <select
                                  className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                                  value={field.role ?? ''}
                                  onChange={event => updateField(index, fieldIndex, { role: (event.target.value || undefined) as ServiceField['role'] })}
                                >
                                  {FIELD_ROLES.map(role => <option key={role.value || 'none'} value={role.value}>{role.label}</option>)}
                                </select>
                              </div>
                            </div>

                            {field.type === 'select' && (
                              <div className="space-y-2 rounded-lg border border-indigo-100 bg-indigo-50/60 p-3">
                                <div className="flex items-center justify-between">
                                  <div>
                                    <Label className="text-xs">Select options</Label>
                                    <p className="text-xs text-gray-500">Cấu hình các lựa chọn hiển thị cho field select.</p>
                                  </div>
                                  <Button type="button" variant="ghost" size="sm" onClick={() => addSelectOption(index, fieldIndex)}>
                                    <Plus className="w-3.5 h-3.5" /> Thêm option
                                  </Button>
                                </div>
                                <div className="space-y-2">
                                  {(field.options ?? []).map((option, optionIndex) => {
                                    const optionValue = typeof option === 'string' ? option : option.value;
                                    const optionLabel = typeof option === 'string' ? { vi: option, en: option } : option.label;
                                    return (
                                      <div key={`${field.key}-${optionIndex}`} className="rounded-lg border border-gray-200 bg-white p-3 space-y-2">
                                        <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
                                          <div className="md:col-span-2 space-y-1.5">
                                            <Label className="text-xs">Value</Label>
                                            <Input value={optionValue} onChange={event => updateSelectOption(index, fieldIndex, optionIndex, { value: event.target.value })} placeholder="massage_60" />
                                          </div>
                                          <div className="md:col-span-4">
                                            <LocalizedTextEditor label="Option label" value={optionLabel} onChange={value => updateSelectOption(index, fieldIndex, optionIndex, { label: value })} placeholder="Option label" />
                                          </div>
                                        </div>
                                        <div className="flex justify-end">
                                          <Button type="button" variant="ghost" size="icon" onClick={() => removeSelectOption(index, fieldIndex, optionIndex)}>
                                            <Trash2 className="w-4 h-4 text-red-500" />
                                          </Button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                  {!(field.options?.length) && (
                                    <div className="rounded-lg border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">
                                      Chưa có option nào. Bấm “Thêm option” để tạo lựa chọn.
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-6 gap-2 items-start">
                              <div className="md:col-span-5">
                                <LocalizedTextEditor label="Help text" value={field.helpText} onChange={value => updateField(index, fieldIndex, { helpText: value })} placeholder="Help text" multiline />
                              </div>
                              <div className="md:col-span-1 flex items-center justify-between gap-2 pt-6">
                                <label className="flex items-center gap-2 text-xs text-gray-700">
                                  <input type="checkbox" checked={Boolean(field.required)} onChange={event => updateField(index, fieldIndex, { required: event.target.checked })} />
                                  Required
                                </label>
                                <Button type="button" variant="ghost" size="icon" onClick={() => updateService(index, { formSchema: (service.formSchema ?? []).filter((_, fieldIdx) => fieldIdx !== fieldIndex) })}>
                                  <Trash2 className="w-4 h-4 text-red-500" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Badge variant="gray">fields: {(service.formSchema ?? []).length}</Badge>
                      <Badge variant="gray">triggers: {(service.triggers ?? []).length}</Badge>
                      <Badge variant={service.enabled ? 'success' : 'gray'}>{service.enabled ? 'đang hiển thị' : 'đang ẩn'}</Badge>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
