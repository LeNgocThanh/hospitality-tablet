'use client';
import { useEffect, useMemo, useState } from 'react';
import { hotelApi, laundryApi } from '@/api/client';
import type { Hotel, LocalizedText } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { BarChart3, CreditCard, Plus, RefreshCw, Save, Trash2, WashingMachine } from 'lucide-react';

type Tab = 'catalog' | 'orders' | 'bills' | 'reports';
type LaundryCategory = { id: string; key: string; name: LocalizedText; priority?: number; enabled?: boolean };
type LaundryItem = { id: string; sku: string; categoryId?: string; name: LocalizedText; enabled?: boolean; available?: boolean };
type LaundryPrice = { id: string; itemId: string; serviceType: string; price: string; currency: string; enabled?: boolean };
type LaundryOrder = {
  id: string;
  orderCode: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentReference?: string;
  guestName?: string;
  guestPhone?: string;
  roomNumber?: string;
  pickupTime?: string;
  deliveryTime?: string;
  note?: string;
  express?: boolean;
  expressSurcharge?: string;
  promisedAt?: string;
  total: string;
  currency: string;
  createdAt: string;
};
type LaundryReport = {
  totalOrders: number;
  totalRevenue: number;
  unpaidAmount: number;
  byStatus: Record<string, number>;
  byPaymentStatus: Record<string, number>;
  itemSales: Array<{ itemId: string; name: LocalizedText; quantity: number; revenue: number }>;
};
type PaymentTransaction = {
  id: string;
  targetId: string;
  reference: string;
  expectedAmount: string;
  receivedAmount?: string;
  currency: string;
  status: string;
  transferContent?: string;
  note?: string;
  updatedAt: string;
  createdAt: string;
};

const SERVICE_TYPES = [
  { value: 'wash', label: 'Giặt' },
  { value: 'dry_clean', label: 'Giặt khô' },
  { value: 'iron', label: 'Là/Ủi' },
  { value: 'wash_iron', label: 'Giặt + là' },
];

/** Giá cũ kiểu "Nhanh" chỉ còn để hiển thị: giặt nhanh giờ là phụ phí % cấp order (cài đặt khách sạn). */
const LEGACY_SERVICE_LABEL: Record<string, string> = { express: 'Nhanh (kiểu cũ, đã tắt)' };

const ORDER_STATUSES = [
  { value: 'submitted', label: 'Mới gửi' },
  { value: 'accepted', label: 'Đã nhận yêu cầu' },
  { value: 'inspected', label: 'Đã lấy & kiểm đồ' },
  { value: 'processing', label: 'Đang giặt' },
  { value: 'ready', label: 'Giặt xong' },
  { value: 'delivered', label: 'Đã trả đồ' },
  { value: 'completed', label: 'Hoàn tất' },
  { value: 'cancelled', label: 'Đã hủy' },
];

/** Trạng thái chỉ đi tiến (được nhảy bước); huỷ khi chưa kết thúc. Khớp luật backend. */
function orderStatusOptions(current: string) {
  if (['completed', 'cancelled'].includes(current)) return ORDER_STATUSES.filter(status => status.value === current);
  const sequence = ORDER_STATUSES.filter(status => status.value !== 'cancelled');
  const index = sequence.findIndex(status => status.value === current);
  const next = index < 0 ? sequence : sequence.slice(index);
  return [...next, ORDER_STATUSES.find(status => status.value === 'cancelled')!];
}

const PAYMENT_STATUSES = [
  { value: 'unpaid', label: 'Chưa thanh toán' },
  { value: 'paid', label: 'Đã thanh toán' },
  { value: 'refunded', label: 'Đã hoàn tiền' },
  { value: 'voided', label: 'Đã hủy thanh toán' },
];

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Tiền mặt' },
  { value: 'bank_transfer', label: 'Chuyển khoản' },
  { value: 'card', label: 'Thẻ' },
  { value: 'qr', label: 'QR' },
  { value: 'room_charge', label: 'Ghi nợ phòng' },
  { value: 'other', label: 'Khác' },
];

function pickText(value: LocalizedText | undefined) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function money(value: string | number, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

function dateTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN') : '—';
}

function statusLabel(value: string) {
  return ORDER_STATUSES.find(item => item.value === value)?.label ?? value;
}

function paymentLabel(value?: string) {
  return PAYMENT_STATUSES.find(item => item.value === value)?.label ?? value ?? 'Chưa thanh toán';
}

function paymentTransactionLabel(value: string) {
  return {
    pending: 'Chờ đối soát',
    matched: 'Đã khớp',
    amount_mismatch: 'Lệch tiền',
    manual_confirmed: 'Xác nhận tay',
    cancelled: 'Đã hủy',
    expired: 'Hết hạn',
  }[value] ?? value;
}

export default function LaundryPage() {
  const [tab, setTab] = useState<Tab>('catalog');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [categories, setCategories] = useState<LaundryCategory[]>([]);
  const [items, setItems] = useState<LaundryItem[]>([]);
  const [prices, setPrices] = useState<LaundryPrice[]>([]);
  const [orders, setOrders] = useState<LaundryOrder[]>([]);
  const [bills, setBills] = useState<LaundryOrder[]>([]);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>([]);
  const [report, setReport] = useState<LaundryReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);
  const [orderFilter, setOrderFilter] = useState({ status: '', from: '', to: '' });
  const [billFilter, setBillFilter] = useState({ paymentStatus: '', from: '', to: '' });
  const [reportFilter, setReportFilter] = useState({ from: '', to: '' });
  const [categoryForm, setCategoryForm] = useState({ key: '', nameVi: '', nameEn: '' });
  const [itemForm, setItemForm] = useState({ sku: '', categoryId: '', nameVi: '', nameEn: '' });
  const [priceForm, setPriceForm] = useState({ itemId: '', serviceType: 'wash', price: '' });

  const categoryById = useMemo(() => new Map(categories.map(item => [item.id, item])), [categories]);
  const itemById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);

  useEffect(() => {
    hotelApi.list().then(res => {
      const rows = res.data ?? [];
      setHotels(rows);
      setHotelSlug(rows[0]?.slug ?? '');
    }).catch(() => setHotels([]));
  }, []);

  useEffect(() => {
    if (hotelSlug) loadData();
  }, [hotelSlug]);

  async function loadData() {
    setLoading(true);
    try {
      const [catRes, itemRes, priceRes, orderRes, billRes, paymentRes, reportRes] = await Promise.all([
        laundryApi.listCategories(hotelSlug),
        laundryApi.listItems(hotelSlug),
        laundryApi.listPrices(hotelSlug),
        laundryApi.listOrders(hotelSlug, compactParams(orderFilter)),
        laundryApi.listBills(hotelSlug, compactParams(billFilter)),
        laundryApi.listPaymentTransactions(hotelSlug, { limit: 80 }).catch(() => ({ data: [] })),
        laundryApi.reportSummary(hotelSlug, compactParams(reportFilter)),
      ]);
      setCategories(catRes.data ?? []);
      setItems(itemRes.data ?? []);
      setPrices(priceRes.data ?? []);
      setOrders(orderRes.data ?? []);
      setBills(billRes.data ?? []);
      setPaymentTransactions(paymentRes.data ?? []);
      setReport(reportRes.data ?? null);
    } finally {
      setLoading(false);
    }
  }

  async function reloadOrders() {
    if (!hotelSlug) return;
    const res = await laundryApi.listOrders(hotelSlug, compactParams(orderFilter));
    setOrders(res.data ?? []);
  }

  async function reloadBills() {
    if (!hotelSlug) return;
    const [res, paymentRes] = await Promise.all([
      laundryApi.listBills(hotelSlug, compactParams(billFilter)),
      laundryApi.listPaymentTransactions(hotelSlug, { limit: 80 }).catch(() => ({ data: [] })),
    ]);
    setBills(res.data ?? []);
    setPaymentTransactions(paymentRes.data ?? []);
  }

  async function reloadReport() {
    if (!hotelSlug) return;
    const res = await laundryApi.reportSummary(hotelSlug, compactParams(reportFilter));
    setReport(res.data ?? null);
  }

  async function createCategory() {
    if (!categoryForm.key.trim() || !categoryForm.nameVi.trim()) return;
    setSaving(true);
    try {
      await laundryApi.createCategory(hotelSlug, { key: categoryForm.key.trim(), name: { vi: categoryForm.nameVi.trim(), en: categoryForm.nameEn.trim() } });
      setCategoryForm({ key: '', nameVi: '', nameEn: '' });
      await loadData();
      setToast({ msg: 'Đã tạo nhóm đồ giặt là', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được nhóm đồ', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function createItem() {
    if (!itemForm.sku.trim() || !itemForm.nameVi.trim()) return;
    setSaving(true);
    try {
      await laundryApi.createItem(hotelSlug, { sku: itemForm.sku.trim(), categoryId: itemForm.categoryId || undefined, name: { vi: itemForm.nameVi.trim(), en: itemForm.nameEn.trim() } });
      setItemForm({ sku: '', categoryId: '', nameVi: '', nameEn: '' });
      await loadData();
      setToast({ msg: 'Đã tạo loại đồ giặt', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được loại đồ', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function createPrice() {
    if (!priceForm.itemId || !priceForm.price) return;
    setSaving(true);
    try {
      await laundryApi.createPrice(hotelSlug, {
        itemId: priceForm.itemId,
        serviceType: priceForm.serviceType,
        price: priceForm.price,
        currency: 'VND',
      });
      setPriceForm({ itemId: '', serviceType: 'wash', price: '' });
      await loadData();
      setToast({ msg: 'Đã lưu giá giặt là', type: 'success' });
    } catch {
      setToast({ msg: 'Không lưu được giá', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function remove(kind: 'category' | 'item' | 'price', id: string) {
    if (!confirm('Xóa mục này?')) return;
    if (kind === 'category') await laundryApi.deleteCategory(hotelSlug, id);
    if (kind === 'item') await laundryApi.deleteItem(hotelSlug, id);
    if (kind === 'price') await laundryApi.deletePrice(hotelSlug, id);
    await loadData();
  }

  async function updateOrderStatus(order: LaundryOrder, status: string) {
    if (status === order.status) return;
    const note = prompt('Ghi chú trạng thái nếu có') ?? undefined;
    try {
      await laundryApi.updateOrderStatus(hotelSlug, order.id, status, note);
    } catch (err: any) {
      const code = err?.response?.data?.message;
      const messages: Record<string, string> = {
        LAUNDRY_STATUS_TRANSITION_INVALID: 'Trạng thái chỉ được đi tiến.',
        LAUNDRY_ORDER_HAS_PAYMENT: 'Order đã thu tiền: hoàn tiền trước khi huỷ.',
      };
      setToast({ msg: messages[code] ?? (typeof code === 'string' ? code : 'Không đổi được trạng thái'), type: 'error' });
    }
    await loadData();
  }

  async function updatePaymentStatus(order: LaundryOrder, paymentStatus: string, method?: string) {
    const reference = paymentStatus === 'paid' ? prompt('Mã tham chiếu thanh toán nếu có') ?? undefined : undefined;
    const note = prompt('Ghi chú thanh toán nếu có') ?? undefined;
    await laundryApi.updatePaymentStatus(hotelSlug, order.id, { paymentStatus, method, reference, note });
    await loadData();
  }

  async function confirmPaymentTransaction(transaction: PaymentTransaction) {
    const note = prompt('Ghi chú xác nhận thanh toán nếu có') ?? undefined;
    try {
      await laundryApi.confirmPaymentTransaction(hotelSlug, transaction.id, { note });
      setToast({ msg: 'Đã xác nhận thanh toán', type: 'success' });
    } catch (err: any) {
      const code = err?.response?.data?.message;
      if (code !== 'PAYMENT_AMOUNT_SHORT') {
        setToast({ msg: typeof code === 'string' ? `Không xác nhận được: ${code}` : 'Không xác nhận được thanh toán', type: 'error' });
        return;
      }
      // Khách chuyển thiếu: chỉ đánh dấu đã trả khi staff chấp nhận phần thiếu.
      const received = transaction.receivedAmount ? money(transaction.receivedAmount, transaction.currency) : '?';
      const ok = confirm(`Khách chuyển thiếu (nhận ${received}, cần ${money(transaction.expectedAmount, transaction.currency)}). Vẫn coi order là đã trả đủ?`);
      if (!ok) return;
      try {
        await laundryApi.confirmPaymentTransaction(hotelSlug, transaction.id, { note, acceptShortfall: true });
        setToast({ msg: 'Đã xác nhận, chấp nhận khách trả thiếu', type: 'success' });
      } catch {
        setToast({ msg: 'Không xác nhận được thanh toán', type: 'error' });
        return;
      }
    }
    await loadData();
  }

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Mini app</p>
          <h1 className="text-3xl font-bold text-gray-900">Giặt là</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý bảng giá, order, bill và báo cáo doanh thu giặt là.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="w-72">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadData} disabled={!hotelSlug || loading}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl bg-gray-100 p-2">
        <TabButton active={tab === 'catalog'} onClick={() => setTab('catalog')}>Catalog & Giá</TabButton>
        <TabButton active={tab === 'orders'} onClick={() => setTab('orders')}>Orders</TabButton>
        <TabButton active={tab === 'bills'} onClick={() => setTab('bills')}>Bills</TabButton>
        <TabButton active={tab === 'reports'} onClick={() => setTab('reports')}>Báo cáo</TabButton>
      </div>

      {loading ? <Spinner /> : (
        <>
          {tab === 'catalog' && (
            <CatalogTab
              categories={categories}
              items={items}
              prices={prices}
              categoryById={categoryById}
              itemById={itemById}
              categoryForm={categoryForm}
              itemForm={itemForm}
              priceForm={priceForm}
              saving={saving}
              onCategoryForm={setCategoryForm}
              onItemForm={setItemForm}
              onPriceForm={setPriceForm}
              onCreateCategory={createCategory}
              onCreateItem={createItem}
              onCreatePrice={createPrice}
              onRemove={remove}
            />
          )}
          {tab === 'orders' && (
            <OrdersTab
              orders={orders}
              filter={orderFilter}
              onFilter={setOrderFilter}
              onReload={reloadOrders}
              onStatus={updateOrderStatus}
            />
          )}
          {tab === 'bills' && (
            <BillsTab
              bills={bills}
              paymentTransactions={paymentTransactions}
              filter={billFilter}
              onFilter={setBillFilter}
              onReload={reloadBills}
              onPayment={updatePaymentStatus}
              onConfirmPaymentTransaction={confirmPaymentTransaction}
            />
          )}
          {tab === 'reports' && (
            <ReportsTab
              report={report}
              filter={reportFilter}
              onFilter={setReportFilter}
              onReload={reloadReport}
            />
          )}
        </>
      )}
    </div>
  );
}

function CatalogTab(props: {
  categories: LaundryCategory[];
  items: LaundryItem[];
  prices: LaundryPrice[];
  categoryById: Map<string, LaundryCategory>;
  itemById: Map<string, LaundryItem>;
  categoryForm: { key: string; nameVi: string; nameEn: string };
  itemForm: { sku: string; categoryId: string; nameVi: string; nameEn: string };
  priceForm: { itemId: string; serviceType: string; price: string };
  saving: boolean;
  onCategoryForm: (form: { key: string; nameVi: string; nameEn: string }) => void;
  onItemForm: (form: { sku: string; categoryId: string; nameVi: string; nameEn: string }) => void;
  onPriceForm: (form: { itemId: string; serviceType: string; price: string }) => void;
  onCreateCategory: () => void;
  onCreateItem: () => void;
  onCreatePrice: () => void;
  onRemove: (kind: 'category' | 'item' | 'price', id: string) => void;
}) {
  const { categories, items, prices, categoryById, itemById, categoryForm, itemForm, priceForm, saving, onCategoryForm, onItemForm, onPriceForm, onCreateCategory, onCreateItem, onCreatePrice, onRemove } = props;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Nhóm đồ giặt</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-3">
            <Input placeholder="key: clothes" value={categoryForm.key} onChange={e => onCategoryForm({ ...categoryForm, key: e.target.value })} />
            <Input placeholder="Tên VI" value={categoryForm.nameVi} onChange={e => onCategoryForm({ ...categoryForm, nameVi: e.target.value })} />
            <Input placeholder="Tên EN" value={categoryForm.nameEn} onChange={e => onCategoryForm({ ...categoryForm, nameEn: e.target.value })} />
          </div>
          <Button onClick={onCreateCategory} loading={saving}><Plus className="h-4 w-4" /> Thêm nhóm</Button>
          <div className="divide-y rounded-xl border">
            {categories.length === 0 ? <Empty message="Chưa có nhóm đồ" /> : categories.map(category => (
              <div key={category.id} className="flex items-center justify-between p-3">
                <div><p className="font-medium">{pickText(category.name)}</p><p className="text-xs text-gray-500">{category.key}</p></div>
                <Button variant="ghost" size="icon" onClick={() => onRemove('category', category.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Loại quần áo / đồ giặt</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-2">
            <Input placeholder="SKU: shirt" value={itemForm.sku} onChange={e => onItemForm({ ...itemForm, sku: e.target.value })} />
            <Select value={itemForm.categoryId} onChange={e => onItemForm({ ...itemForm, categoryId: e.target.value })}>
              <option value="">Không chọn nhóm</option>
              {categories.map(category => <option key={category.id} value={category.id}>{pickText(category.name)}</option>)}
            </Select>
            <Input placeholder="Tên VI" value={itemForm.nameVi} onChange={e => onItemForm({ ...itemForm, nameVi: e.target.value })} />
            <Input placeholder="Tên EN" value={itemForm.nameEn} onChange={e => onItemForm({ ...itemForm, nameEn: e.target.value })} />
          </div>
          <Button onClick={onCreateItem} loading={saving}><Plus className="h-4 w-4" /> Thêm loại đồ</Button>
          <div className="divide-y rounded-xl border">
            {items.length === 0 ? <Empty message="Chưa có loại đồ" /> : items.map(item => (
              <div key={item.id} className="flex items-center justify-between p-3">
                <div>
                  <p className="font-medium">{pickText(item.name)}</p>
                  <p className="text-xs text-gray-500">{item.sku} · {pickText(categoryById.get(item.categoryId ?? '')?.name) || 'Chưa phân nhóm'}</p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => onRemove('item', item.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Bảng giá theo loại giặt</CardTitle>
          <p className="text-xs text-gray-500">Giặt nhanh không nhập giá riêng: là phụ phí % trên giá thường, cấu hình ở Cài đặt khách sạn → Giặt là.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-4">
            <Select value={priceForm.itemId} onChange={e => onPriceForm({ ...priceForm, itemId: e.target.value })}>
              <option value="">Chọn loại đồ</option>
              {items.map(item => <option key={item.id} value={item.id}>{pickText(item.name)}</option>)}
            </Select>
            <Select value={priceForm.serviceType} onChange={e => onPriceForm({ ...priceForm, serviceType: e.target.value })}>
              {SERVICE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
            </Select>
            <Input placeholder="Giá" value={priceForm.price} onChange={e => onPriceForm({ ...priceForm, price: e.target.value })} />
            <Button onClick={onCreatePrice} loading={saving}><Save className="h-4 w-4" /> Lưu giá</Button>
          </div>
          <DataTable
            empty="Chưa có bảng giá"
            headers={['Loại đồ', 'Dịch vụ', 'Giá', '']}
            rows={prices.map(price => [
              pickText(itemById.get(price.itemId)?.name),
              SERVICE_TYPES.find(type => type.value === price.serviceType)?.label ?? LEGACY_SERVICE_LABEL[price.serviceType] ?? price.serviceType,
              money(price.price, price.currency),
              <Button key={price.id} variant="ghost" size="icon" onClick={() => onRemove('price', price.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>,
            ])}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function OrdersTab({ orders, filter, onFilter, onReload, onStatus }: {
  orders: LaundryOrder[];
  filter: { status: string; from: string; to: string };
  onFilter: (filter: { status: string; from: string; to: string }) => void;
  onReload: () => void;
  onStatus: (order: LaundryOrder, status: string) => void;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Orders giặt là</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <FilterBar>
          <Select value={filter.status} onChange={e => onFilter({ ...filter, status: e.target.value })}>
            <option value="">Tất cả trạng thái</option>
            {ORDER_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
          <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
          <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Lọc order</Button>
        </FilterBar>
        <DataTable
          empty="Chưa có order giặt là"
          headers={['Order', 'Khách/phòng', 'Thời gian', 'Tổng', 'Thanh toán', 'Trạng thái']}
          rows={orders.map(order => [
            <div key="code">
              <p className="font-semibold">{order.orderCode}</p>
              {order.express ? <Badge variant="warning">Giặt nhanh</Badge> : null}
            </div>,
            <div key="guest">{order.guestName || 'Khách'}{order.roomNumber ? <p className="text-xs text-gray-500">Phòng {order.roomNumber}</p> : null}</div>,
            <div key="time" className="text-sm">
              <p>{dateTime(order.createdAt)}</p>
              {order.pickupTime ? <p className="text-xs text-gray-500">Lấy: {order.pickupTime}</p> : null}
              {order.promisedAt ? <p className="text-xs text-gray-500">Hạn trả: {dateTime(order.promisedAt)}</p> : null}
            </div>,
            <div key="total">
              {money(order.total, order.currency)}
              {order.express && Number(order.expressSurcharge ?? 0) > 0 ? <p className="text-xs text-gray-500">gồm phụ phí {money(order.expressSurcharge ?? 0, order.currency)}</p> : null}
            </div>,
            <Badge key="payment" variant={order.paymentStatus === 'paid' ? 'success' : 'gray'}>{paymentLabel(order.paymentStatus)}</Badge>,
            <div key="status" className="flex items-center gap-2">
              <Badge variant="info">{statusLabel(order.status)}</Badge>
              <Select value={order.status} onChange={e => onStatus(order, e.target.value)} className="w-40">
                {orderStatusOptions(order.status).map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
              </Select>
            </div>,
          ])}
        />
      </CardContent>
    </Card>
  );
}

function BillsTab({ bills, paymentTransactions, filter, onFilter, onReload, onPayment, onConfirmPaymentTransaction }: {
  bills: LaundryOrder[];
  paymentTransactions: PaymentTransaction[];
  filter: { paymentStatus: string; from: string; to: string };
  onFilter: (filter: { paymentStatus: string; from: string; to: string }) => void;
  onReload: () => void;
  onPayment: (order: LaundryOrder, paymentStatus: string, method?: string) => void;
  onConfirmPaymentTransaction: (transaction: PaymentTransaction) => void;
}) {
  const [methodDraft, setMethodDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    setMethodDraft(current => ({
      ...Object.fromEntries(bills.map(order => [order.id, order.paymentMethod || 'cash'])),
      ...current,
    }));
  }, [bills]);

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5" /> Bills giặt là</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <FilterBar>
          <Select value={filter.paymentStatus} onChange={e => onFilter({ ...filter, paymentStatus: e.target.value })}>
            <option value="">Tất cả thanh toán</option>
            {PAYMENT_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
          <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
          <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Lọc bill</Button>
        </FilterBar>
        <DataTable
          empty="Chưa có bill giặt là"
          headers={['Bill', 'Khách/phòng', 'Tổng', 'Phương thức', 'Thanh toán', 'Cập nhật']}
          rows={bills.map(order => [
            <div key="bill"><p className="font-semibold">{order.orderCode}</p><p className="text-xs text-gray-500">{dateTime(order.createdAt)}</p></div>,
            <div key="guest">{order.guestName || 'Khách'}{order.roomNumber ? <p className="text-xs text-gray-500">Phòng {order.roomNumber}</p> : null}</div>,
            money(order.total, order.currency),
            <Select key="method" value={methodDraft[order.id] ?? order.paymentMethod ?? 'cash'} onChange={e => setMethodDraft(current => ({ ...current, [order.id]: e.target.value }))} className="w-40">
              {PAYMENT_METHODS.map(method => <option key={method.value} value={method.value}>{method.label}</option>)}
            </Select>,
            <Badge key="payment" variant={order.paymentStatus === 'paid' ? 'success' : 'gray'}>{paymentLabel(order.paymentStatus)}</Badge>,
            <Select key="update" value={order.paymentStatus ?? 'unpaid'} onChange={e => onPayment(order, e.target.value, methodDraft[order.id] ?? order.paymentMethod ?? 'cash')} className="w-44">
              {PAYMENT_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
            </Select>,
          ])}
        />
        <div className="pt-2">
          <h3 className="mb-3 text-base font-semibold text-gray-900">Giao dịch VietQR / đối soát</h3>
          <DataTable
            empty="Chưa có giao dịch VietQR giặt là"
            headers={['Mã order', 'Số tiền', 'Trạng thái', 'Nội dung CK', 'Thời gian', 'Thao tác']}
            rows={paymentTransactions.map(transaction => [
              <div key="ref">
                <p className="font-semibold">{transaction.reference}</p>
                <p className="text-xs text-gray-500">{transaction.id}</p>
              </div>,
              <div key="amount">
                <p>{money(transaction.expectedAmount, transaction.currency)}</p>
                {transaction.receivedAmount ? <p className="text-xs text-gray-500">Nhận: {money(transaction.receivedAmount, transaction.currency)}</p> : null}
              </div>,
              <Badge key="status" variant={transaction.status === 'matched' || transaction.status === 'manual_confirmed' ? 'success' : transaction.status === 'amount_mismatch' ? 'warning' : 'gray'}>{paymentTransactionLabel(transaction.status)}</Badge>,
              <span key="content" className="text-sm text-gray-600">{transaction.transferContent || '—'}</span>,
              dateTime(transaction.updatedAt ?? transaction.createdAt),
              transaction.status === 'pending' || transaction.status === 'amount_mismatch'
                ? <Button key="confirm" variant="outline" size="sm" onClick={() => onConfirmPaymentTransaction(transaction)}>Xác nhận tay</Button>
                : <span key="done" className="text-xs text-gray-400">Đã xử lý</span>,
            ])}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function ReportsTab({ report, filter, onFilter, onReload }: {
  report: LaundryReport | null;
  filter: { from: string; to: string };
  onFilter: (filter: { from: string; to: string }) => void;
  onReload: () => void;
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" /> Báo cáo giặt là</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <FilterBar>
            <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
            <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
            <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Xem báo cáo</Button>
          </FilterBar>
          <div className="grid gap-4 md:grid-cols-3">
            <Metric title="Tổng order" value={report?.totalOrders ?? 0} />
            <Metric title="Doanh thu đã thanh toán" value={money(report?.totalRevenue ?? 0)} />
            <Metric title="Chưa thu" value={money(report?.unpaidAmount ?? 0)} tone="amber" />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <SummaryCard title="Theo trạng thái order" data={report?.byStatus ?? {}} label={statusLabel} />
        <SummaryCard title="Theo thanh toán" data={report?.byPaymentStatus ?? {}} label={paymentLabel} />
      </div>

      <Card>
        <CardHeader><CardTitle>Loại đồ được giặt nhiều</CardTitle></CardHeader>
        <CardContent>
          <DataTable
            empty="Chưa có dữ liệu bán hàng"
            headers={['Loại đồ', 'Số lượng', 'Doanh thu']}
            rows={(report?.itemSales ?? []).map(item => [
              pickText(item.name),
              item.quantity,
              money(item.revenue),
            ])}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={active ? 'rounded-xl bg-white px-4 py-2 text-sm font-semibold text-indigo-700 shadow' : 'rounded-xl px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/70'}
    >
      {children}
    </button>
  );
}

function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 md:grid-cols-4">{children}</div>;
}

function Metric({ title, value, tone }: { title: string; value: string | number; tone?: 'amber' }) {
  return (
    <div className={tone === 'amber' ? 'rounded-2xl border border-amber-200 bg-amber-50 p-4' : 'rounded-2xl border bg-white p-4'}>
      <p className="text-sm text-gray-500">{title}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function SummaryCard({ title, data, label }: { title: string; data: Record<string, number>; label: (value: string) => string }) {
  const entries = Object.entries(data);
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {entries.length === 0 ? <Empty message="Chưa có dữ liệu" /> : entries.map(([key, value]) => (
          <div key={key} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-sm">
            <span>{label(key)}</span>
            <span className="font-semibold">{value}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DataTable({ headers, rows, empty }: { headers: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-left text-gray-500">
          <tr>{headers.map(header => <th key={header} className="p-3 font-medium">{header}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.length === 0 ? (
            <tr><td colSpan={headers.length}><Empty message={empty} /></td></tr>
          ) : rows.map((row, index) => (
            <tr key={index} className="hover:bg-gray-50">
              {row.map((cell, cellIndex) => <td key={cellIndex} className="p-3 align-top">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function compactParams<T extends Record<string, any>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== '' && item !== undefined)) as T;
}
