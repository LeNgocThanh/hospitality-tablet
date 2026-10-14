'use client';
import { useState, useEffect } from 'react';
import { hotelApi, webhookApi } from '@/api/client';
import type { Hotel, Webhook, WebhookDelivery } from '@/types';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Label, Badge, Select, Empty, Spinner, Toast,
} from '@/components/ui';
import { Plus, Trash2, RefreshCw, ChevronDown, ChevronRight, Shield } from 'lucide-react';
import { formatDate } from '@/lib/utils';

export default function WebhooksPage() {
  const [hotels,   setHotels]   = useState<Hotel[]>([]);
  const [slug,     setSlug]     = useState('');
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [loading,  setLoading]  = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ url: '', events: ['conversation.created'] as string[] });
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, WebhookDelivery[]>>({});
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    hotelApi.list().then(r => {
      setHotels(r.data);
      if (r.data.length > 0) setSlug(r.data[0].slug);
    });
  }, []);

  useEffect(() => { if (slug) load(); }, [slug]);

  async function load() {
    setLoading(true);
    try {
      const res = await webhookApi.list(slug);
      setWebhooks(res.data);
    } finally { setLoading(false); }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await webhookApi.create(slug, form);
      setToast({ msg: 'Tạo webhook thành công', type: 'success' });
      setShowCreate(false);
      setForm({ url: '', events: ['conversation.created'] });
      load();
    } catch { setToast({ msg: 'Lỗi tạo webhook', type: 'error' }); }
    finally { setCreating(false); }
  }

  async function deleteWebhook(id: string) {
    if (!confirm('Xóa webhook này?')) return;
    try {
      await webhookApi.delete(id);
      setWebhooks(prev => prev.filter(w => w.id !== id));
      setToast({ msg: 'Đã xóa webhook', type: 'success' });
    } catch { setToast({ msg: 'Lỗi xóa', type: 'error' }); }
  }

  async function rotateSecret(id: string) {
    if (!confirm('Rotate secret sẽ làm các chữ ký cũ không hợp lệ. Tiếp tục?')) return;
    try {
      const res = await webhookApi.rotateSecret(id);
      setToast({ msg: `Secret mới: ${res.data.secret}`, type: 'success' });
    } catch { setToast({ msg: 'Lỗi rotate secret', type: 'error' }); }
  }

  async function loadDeliveries(id: string) {
    if (expanded === id) { setExpanded(null); return; }
    setExpanded(id);
    if (!deliveries[id]) {
      const res = await webhookApi.deliveries(id);
      setDeliveries(prev => ({ ...prev, [id]: res.data }));
    }
  }

  function toggleEvent(event: string) {
    setForm(f => ({
      ...f,
      events: f.events.includes(event) ? f.events.filter(e => e !== event) : [...f.events, event],
    }));
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Webhooks</h1>
          <p className="text-gray-500 text-sm mt-0.5">Nhận sự kiện real-time từ hệ thống</p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={slug} onChange={e => setSlug(e.target.value)} className="w-56">
            {hotels.map(h => <option key={h.slug} value={h.slug}>{h.name}</option>)}
          </Select>
          <Button onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4" /> Thêm webhook
          </Button>
        </div>
      </div>

      {/* HMAC docs */}
      <Card className="mb-6 bg-indigo-50 border-indigo-200">
        <CardContent className="py-4 flex gap-3">
          <Shield className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
          <div className="text-sm text-indigo-800">
            <p className="font-medium mb-1">Xác thực chữ ký HMAC-SHA256</p>
            <code className="text-xs bg-indigo-100 px-2 py-1 rounded block">
              signature = HMAC-SHA256(secret, rawBody) → so sánh với header X-VBot-Signature-256
            </code>
          </div>
        </CardContent>
      </Card>

      {/* Create form */}
      {showCreate && (
        <Card className="mb-6">
          <CardHeader><CardTitle>Tạo webhook mới</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={create} className="space-y-4 max-w-lg">
              <div className="space-y-1.5">
                <Label>URL endpoint *</Label>
                <Input
                  value={form.url}
                  onChange={e => setForm(f => ({ ...f, url: e.target.value }))}
                  placeholder="https://your-server.com/webhook"
                  type="url" required
                />
              </div>
              <div className="space-y-2">
                <Label>Events</Label>
                {['conversation.created', 'conversation.error'].map(ev => (
                  <label key={ev} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.events.includes(ev)}
                      onChange={() => toggleEvent(ev)}
                      className="rounded border-gray-300 text-indigo-600"
                    />
                    <span className="text-sm text-gray-700 font-mono">{ev}</span>
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" type="button" onClick={() => setShowCreate(false)}>Huỷ</Button>
                <Button type="submit" loading={creating}>Tạo webhook</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Webhook list */}
      {loading ? <div className="flex justify-center py-20"><Spinner /></div> : (
        <div className="space-y-3">
          {webhooks.length === 0 ? (
            <Card><CardContent><Empty message="Chưa có webhook nào" /></CardContent></Card>
          ) : webhooks.map(w => (
            <Card key={w.id}>
              <CardContent className="py-4">
                <div className="flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="text-sm font-medium text-gray-900 truncate">{w.url}</code>
                      <Badge variant={w.isActive ? 'success' : 'gray'}>{w.isActive ? 'Active' : 'Inactive'}</Badge>
                      {w.failureCount > 0 && <Badge variant="danger">{w.failureCount} lỗi</Badge>}
                    </div>
                    <div className="flex gap-3 mt-1">
                      {w.events.map(e => (
                        <span key={e} className="text-xs font-mono text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">{e}</span>
                      ))}
                      <span className="text-xs text-gray-400">Tạo {formatDate(w.createdAt)}</span>
                      {w.lastTriggeredAt && (
                        <span className="text-xs text-gray-400">Kích hoạt {formatDate(w.lastTriggeredAt)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button variant="ghost" size="sm" onClick={() => rotateSecret(w.id)}>
                      <RefreshCw className="w-3.5 h-3.5" /> Secret
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => loadDeliveries(w.id)}>
                      {expanded === w.id ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      Deliveries
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => deleteWebhook(w.id)}>
                      <Trash2 className="w-4 h-4 text-red-500" />
                    </Button>
                  </div>
                </div>

                {/* Delivery history */}
                {expanded === w.id && (
                  <div className="mt-4 border-t border-gray-100 pt-4">
                    {!deliveries[w.id] ? <Spinner className="w-4 h-4" /> : (
                      deliveries[w.id].length === 0 ? <p className="text-sm text-gray-400">Chưa có delivery</p> : (
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-gray-500">
                              {['Event', 'Status', 'HTTP', 'Thời gian', 'Lần thử', 'Thời điểm'].map(h => (
                                <th key={h} className="text-left py-1.5 pr-4 font-medium">{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-50">
                            {deliveries[w.id].map(d => (
                              <tr key={d.id}>
                                <td className="py-1.5 pr-4 font-mono text-indigo-600">{d.event}</td>
                                <td className="py-1.5 pr-4">
                                  <Badge variant={d.success ? 'success' : 'danger'}>{d.success ? '✓' : '✗'}</Badge>
                                </td>
                                <td className="py-1.5 pr-4 font-mono">{d.statusCode ?? '—'}</td>
                                <td className="py-1.5 pr-4 font-mono">{d.durationMs ? `${d.durationMs}ms` : '—'}</td>
                                <td className="py-1.5 pr-4">{d.attempt}</td>
                                <td className="py-1.5 text-gray-400">{formatDate(d.createdAt)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
