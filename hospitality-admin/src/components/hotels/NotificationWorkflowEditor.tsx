'use client';

import type { HotelDepartment, ServiceRegistry } from '@/types';
import { Button, Input, Label } from '@/components/ui';
import { Bell, Plus, Trash2 } from 'lucide-react';

type NotificationRule = {
  id?: string;
  name?: string;
  enabled?: boolean;
  channel?: 'telegram';
  events?: string[];
  serviceIds?: string[];
  serviceKeys?: string[];
  departments?: string[];
  statuses?: string[];
  telegram?: {
    botToken?: string;
    chatId?: string;
  };
};

type Props = {
  rules: NotificationRule[];
  services: ServiceRegistry[];
  departments: HotelDepartment[];
  onChange: (rules: NotificationRule[]) => void;
};

const EVENT_OPTIONS = [
  { value: 'submitted', label: 'Có yêu cầu mới' },
];

const STATUS_OPTIONS = [
  { value: 'submitted', label: 'Mới gửi' },
  { value: 'acknowledged', label: 'Đã nhận' },
  { value: 'processing', label: 'Đang xử lý' },
  { value: 'sent', label: 'Đã gửi đi' },
  { value: 'completed', label: 'Hoàn tất' },
  { value: 'cancelled', label: 'Đã hủy' },
  { value: 'failed', label: 'Lỗi' },
];

function pickLocalizedText(value: string | Record<string, string> | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function toggleListValue(values: string[] | undefined, value: string) {
  const current = values ?? [];
  return current.includes(value) ? current.filter(item => item !== value) : [...current, value];
}

function newRule(): NotificationRule {
  return {
    id: `rule-${Date.now()}`,
    name: 'Thông báo yêu cầu mới',
    enabled: true,
    channel: 'telegram',
    events: ['submitted'],
    departments: ['all'],
    statuses: ['submitted'],
    serviceIds: [],
    serviceKeys: [],
    telegram: {},
  };
}

export function NotificationWorkflowEditor({ rules, services, departments, onChange }: Props) {
  function updateRule(index: number, patch: Partial<NotificationRule>) {
    onChange(rules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule));
  }

  function updateRuleTelegram(index: number, patch: NotificationRule['telegram']) {
    onChange(rules.map((rule, ruleIndex) => (
      ruleIndex === index
        ? { ...rule, telegram: { ...(rule.telegram ?? {}), ...(patch ?? {}) } }
        : rule
    )));
  }

  return (
    <div className="rounded-xl border border-gray-200 p-4 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-indigo-600" />
            <p className="text-sm font-semibold text-gray-900">Notification workflow nâng cao</p>
          </div>
          <p className="mt-1 text-xs text-gray-400">
            Rule giúp gửi Telegram theo từng dịch vụ, bộ phận, trạng thái hoặc chat ID riêng.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rules, newRule()])}>
          <Plus className="w-4 h-4" /> Thêm rule
        </Button>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-4 text-sm text-gray-500">
          Chưa có rule riêng. Khi Telegram bật, hệ thống vẫn gửi theo cấu hình mặc định phía trên.
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule, index) => (
            <div key={rule.id ?? index} className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex-1">
                  <Label>Tên rule</Label>
                  <Input
                    value={rule.name ?? ''}
                    onChange={event => updateRule(index, { name: event.target.value })}
                    placeholder="VD: Housekeeping nhận yêu cầu mới"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => updateRule(index, { enabled: rule.enabled === false })}
                  className={`mt-5 relative w-10 h-5 rounded-full transition-colors ${rule.enabled !== false ? 'bg-indigo-600' : 'bg-gray-200'}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${rule.enabled !== false ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </button>
                <Button type="button" variant="ghost" size="icon" onClick={() => onChange(rules.filter((_, itemIndex) => itemIndex !== index))}>
                  <Trash2 className="w-4 h-4 text-red-500" />
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Dịch vụ áp dụng</Label>
                  <select
                    multiple
                    value={rule.serviceIds ?? []}
                    onChange={event => updateRule(index, { serviceIds: Array.from(event.target.selectedOptions).map(option => option.value) })}
                    className="min-h-28 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {services.map(service => (
                      <option key={service.id} value={service.id}>
                        {pickLocalizedText(service.name) || service.serviceKey}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-gray-400">Không chọn dịch vụ nào nghĩa là áp dụng cho tất cả dịch vụ.</p>
                </div>

                <div className="space-y-1.5">
                  <Label>Bộ phận áp dụng</Label>
                  <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 p-3">
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={(rule.departments ?? []).includes('all')}
                        onChange={() => updateRule(index, { departments: toggleListValue(rule.departments, 'all') })}
                      />
                      Tất cả
                    </label>
                    {departments.filter(item => item.enabled).map(department => (
                      <label key={department.departmentKey} className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={(rule.departments ?? []).includes(department.departmentKey)}
                          onChange={() => updateRule(index, { departments: toggleListValue(rule.departments, department.departmentKey) })}
                        />
                        {department.icon} {pickLocalizedText(department.name) || department.departmentKey}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Sự kiện trigger</Label>
                  <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 p-3">
                    {EVENT_OPTIONS.map(option => (
                      <label key={option.value} className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={(rule.events ?? []).includes(option.value)}
                          onChange={() => updateRule(index, { events: toggleListValue(rule.events, option.value) })}
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Trạng thái áp dụng</Label>
                  <select
                    multiple
                    value={rule.statuses ?? []}
                    onChange={event => updateRule(index, { statuses: Array.from(event.target.selectedOptions).map(option => option.value) })}
                    className="min-h-24 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {STATUS_OPTIONS.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Bot token riêng cho rule</Label>
                  <Input
                    value={rule.telegram?.botToken ?? ''}
                    onChange={event => updateRuleTelegram(index, { botToken: event.target.value })}
                    placeholder="Để trống để dùng token mặc định"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Chat ID riêng cho rule</Label>
                  <Input
                    value={rule.telegram?.chatId ?? ''}
                    onChange={event => updateRuleTelegram(index, { chatId: event.target.value })}
                    placeholder="Để trống để dùng chat ID mặc định"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
