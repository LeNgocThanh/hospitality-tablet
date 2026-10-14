'use client';
import { Button, Input, Label } from '@/components/ui';
import { Plus, Settings, Trash2 } from 'lucide-react';

export type ConfigItem = { key: string; value: string };
export type ConfigBlock = { name: string; items: ConfigItem[] };

type TemplateField = { key: string; label: string; placeholder: string };

export function ConfigBlocksEditor({
  blocks,
  onChange,
}: {
  blocks: ConfigBlock[];
  onChange: (blocks: ConfigBlock[]) => void;
}) {
  const templates: Record<string, { fields: TemplateField[] }> = {
    Spa: {
      fields: [
        { key: 'service_name', label: 'Tên dịch vụ', placeholder: 'Spa' },
        { key: 'service_hours', label: 'Giờ mở cửa', placeholder: '09:00-21:00' },
        { key: 'booking_note', label: 'Ghi chú đặt lịch', placeholder: 'Đặt trước 30 phút' },
      ],
    },
    Shuttle: {
      fields: [
        { key: 'service_name', label: 'Tên dịch vụ', placeholder: 'Shuttle' },
        { key: 'schedule', label: 'Lịch chạy', placeholder: '06:00, 08:00, 10:00, 14:00, 16:00' },
        { key: 'contact', label: 'Liên hệ', placeholder: 'Front Desk' },
      ],
    },
    Restaurant: {
      fields: [
        { key: 'service_name', label: 'Tên dịch vụ', placeholder: 'Restaurant' },
        { key: 'hours', label: 'Giờ mở cửa', placeholder: '06:00-22:00' },
        { key: 'breakfast', label: 'Giờ ăn sáng', placeholder: '06:00-10:00' },
      ],
    },
    Pool: {
      fields: [
        { key: 'service_name', label: 'Tên dịch vụ', placeholder: 'Pool' },
        { key: 'hours', label: 'Giờ mở cửa', placeholder: '06:00-21:00' },
        { key: 'notes', label: 'Ghi chú', placeholder: 'Không cho mang đồ ăn từ ngoài vào' },
      ],
    },
  };

  function updateBlockName(blockIndex: number, name: string) {
    onChange(blocks.map((block, index) => index === blockIndex ? { ...block, name } : block));
  }

  function updateItem(blockIndex: number, itemIndex: number, patch: Partial<ConfigItem>) {
    onChange(blocks.map((block, bi) => bi === blockIndex
      ? { ...block, items: block.items.map((item, ii) => ii === itemIndex ? { ...item, ...patch } : item) }
      : block));
  }

  function addItem(blockIndex: number, field?: TemplateField) {
    onChange(blocks.map((block, bi) => bi === blockIndex
      ? { ...block, items: [...block.items, { key: field?.key ?? '', value: '' }] }
      : block));
  }

  function removeItem(blockIndex: number, itemIndex: number) {
    onChange(blocks.map((block, bi) => bi === blockIndex
      ? { ...block, items: block.items.filter((_, ii) => ii !== itemIndex) }
      : block));
  }

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        {blocks.map((block, blockIndex) => (
          <div key={`${block.name}-${blockIndex}`} className="rounded-2xl border border-gray-200 bg-white p-4 space-y-4 shadow-sm">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-600 flex items-center justify-center shrink-0">
                <Settings className="w-4 h-4" />
              </div>
              <Input value={block.name} onChange={e => updateBlockName(blockIndex, e.target.value)} placeholder="Tên block, ví dụ: Shuttle" className="flex-1" />
              <Button type="button" variant="ghost" size="icon" onClick={() => onChange(blocks.filter((_, index) => index !== blockIndex))}>
                <Trash2 className="w-4 h-4 text-red-500" />
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(templates[block.name]?.fields ?? [
                { key: 'service_name', label: 'Tên dịch vụ', placeholder: 'Spa' },
                { key: 'service_hours', label: 'Giờ mở cửa', placeholder: '09:00-21:00' },
                { key: 'notes', label: 'Ghi chú', placeholder: 'Thông tin thêm...' },
              ]).map(field => (
                <Button key={field.key} type="button" variant="ghost" className="justify-start border border-dashed border-gray-300 hover:border-indigo-400" onClick={() => addItem(blockIndex, field)}>
                  <Plus className="w-4 h-4" /> {field.label}
                </Button>
              ))}
            </div>
            <div className="space-y-3">
              {block.items.map((item, itemIndex) => {
                const fieldMeta = (templates[block.name]?.fields ?? []).find(f => f.key === item.key);
                return (
                  <div key={`${item.key}-${itemIndex}`} className="rounded-xl border border-gray-100 p-3 bg-gray-50/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-gray-900">{fieldMeta?.label ?? item.key ?? 'field_key'}</p>
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeItem(blockIndex, itemIndex)}>
                        <Trash2 className="w-4 h-4 text-red-500" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs text-gray-500">Key</Label>
                        <Input value={item.key} onChange={e => updateItem(blockIndex, itemIndex, { key: e.target.value })} placeholder={fieldMeta?.key ?? 'service_hours'} />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs text-gray-500">Value</Label>
                        <Input value={item.value} onChange={e => updateItem(blockIndex, itemIndex, { value: e.target.value })} placeholder={fieldMeta?.placeholder ?? 'Thông tin...'} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <Button type="button" variant="ghost" onClick={() => onChange([...blocks, { name: '', items: [{ key: '', value: '' }] }])}>
        <Plus className="w-4 h-4" /> Thêm block config
      </Button>
    </div>
  );
}
