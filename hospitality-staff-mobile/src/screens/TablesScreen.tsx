import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
// Lõi thuần JS của `qrcode`: chỉ sinh ma trận điểm, không cần canvas hay module native.
import { create as createQr } from 'qrcode/lib/core/qrcode';
import {
  api,
  staffApi,
  type DiningBill,
  type DiningBillPayment,
  type DiningBillVietqr,
  type DiningPaymentMethodInput,
  type RestaurantTableBoardRow,
} from '../api/client';
import { formatDateTime } from '../lib/format';

type Permissions = { canOpen: boolean; canCollect: boolean; canClose: boolean };

const METHOD_LABEL: Record<string, string> = {
  cash: 'Tiền mặt',
  card: 'Thẻ',
  bank_transfer: 'Chuyển khoản',
  qr: 'VietQR',
  room_charge: 'Ghi nợ phòng',
  other: 'Khác',
};
const KIND_LABEL: Record<string, string> = { payment: 'Thu', refund: 'Huỷ/hoàn', adjustment: 'Điều chỉnh' };
const ERROR_TEXT: Record<string, string> = {
  PAYMENT_EXCEEDS_BALANCE: 'Số tiền lớn hơn số còn phải thu. Nhập đúng số thu vào bill, tiền thối trả khách ngoài hệ thống.',
  INVALID_PAYMENT_AMOUNT: 'Số tiền không hợp lệ.',
  PAYMENT_METHOD_NOT_ALLOWED: 'Hình thức thanh toán này không thu tại bàn được.',
  DINING_SESSION_CLOSED: 'Bill đã đóng, không ghi thêm tiền được.',
  DINING_SESSION_PAYMENT_REQUIRED: 'Bill chưa thu đủ, chưa đóng bàn được.',
  REFUND_REASON_REQUIRED: 'Cần nhập lý do huỷ khoản thu.',
  DINING_PAYMENT_ALREADY_VOIDED: 'Khoản thu này đã được huỷ trước đó.',
  REFUND_EXCEEDS_PAID: 'Số huỷ vượt quá số đã thu.',
  VIETQR_CONFIG_INCOMPLETE: 'Khách sạn chưa cấu hình đủ tài khoản VietQR.',
  TABLE_NOT_FOUND: 'Không tìm thấy bàn (bàn đã bị tắt?).',
};

function errorText(error: unknown) {
  const message = api.errorMessage(error);
  return ERROR_TEXT[message] ?? message;
}

function money(value?: string | number, currency = 'VND') {
  const number = Number(value ?? 0);
  return `${new Intl.NumberFormat('vi-VN').format(Number.isFinite(number) ? number : 0)} ${currency}`;
}

function idleText(value?: string) {
  if (!value) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 60) return `${minutes} phút trước`;
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút trước`;
}

function itemName(snapshot: any) {
  const name = snapshot?.name;
  if (!name) return 'Món';
  if (typeof name === 'string') return name;
  return name.vi ?? name.en ?? Object.values(name).find(Boolean) ?? 'Món';
}

/**
 * Màn Bàn của staff mobile: bàn trống/đang phục vụ/chờ xác nhận, mở/xác nhận bàn, thu tiền, VietQR, đóng bàn.
 * Cùng API và quy tắc với màn Bàn trên staff web.
 */
export function TablesScreen({ hotelSlug, permissions }: { hotelSlug: string; permissions: Permissions }) {
  const [tables, setTables] = useState<RestaurantTableBoardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [billTable, setBillTable] = useState<RestaurantTableBoardRow | null>(null);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'silent') => {
    if (!hotelSlug) return;
    if (mode === 'refresh') setRefreshing(true);
    try {
      const { data } = await staffApi.restaurantTables({ hotelSlug });
      setTables(data.tables ?? []);
    } catch (error) {
      if (mode !== 'silent') Alert.alert('Không tải được danh sách bàn', errorText(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [hotelSlug]);

  useEffect(() => {
    setLoading(true);
    load('initial');
    const timer = setInterval(() => load('silent'), 30000);
    return () => clearInterval(timer);
  }, [load]);

  async function openTable(table: RestaurantTableBoardRow) {
    setBusyId(table.id);
    try {
      await staffApi.openRestaurantTable(table.id, { hotelSlug });
      await load();
    } catch (error) {
      Alert.alert('Không mở được bàn', errorText(error));
    } finally {
      setBusyId('');
    }
  }

  function closeTable(table: RestaurantTableBoardRow) {
    const session = table.session;
    if (!session) return;
    Alert.alert(
      `Đóng ${table.label || table.tableCode}?`,
      `Bill ${session.sessionCode} sẽ hoàn tất, order chưa xác nhận còn lại bị huỷ.`,
      [
        { text: 'Huỷ', style: 'cancel' },
        {
          text: 'Đóng bàn',
          style: 'destructive',
          onPress: async () => {
            setBusyId(table.id);
            try {
              await staffApi.closeDiningSession(session.id, { hotelSlug });
              await load();
            } catch (error) {
              Alert.alert('Không đóng được bàn', errorText(error));
            } finally {
              setBusyId('');
            }
          },
        },
      ],
    );
  }

  if (billTable?.session) {
    return (
      <BillView
        sessionId={billTable.session.id}
        title={billTable.label || billTable.tableCode}
        hotelSlug={hotelSlug}
        canCollect={permissions.canCollect}
        onBack={() => {
          setBillTable(null);
          load();
        }}
      />
    );
  }

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator color="#7c3aed" />
        <Text className="mt-3 text-sm font-semibold text-slate-500">Đang tải danh sách bàn...</Text>
      </View>
    );
  }

  return (
    <FlatList
      data={tables}
      keyExtractor={table => table.id}
      contentContainerClassName="gap-3 p-4 pb-8"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load('refresh')} />}
      ListHeaderComponent={
        <Text className="text-xs font-semibold text-slate-500">
          Mở bàn khi khách ngồi. Bàn chưa mở thì order đầu tiên của khách phải được xác nhận.
        </Text>
      }
      ListEmptyComponent={
        <View className="mt-16 items-center rounded-3xl bg-white p-8">
          <Text className="text-lg font-black text-slate-900">Chưa có bàn nào đang hoạt động</Text>
          <Text className="mt-2 text-center text-sm text-slate-500">Bàn được tạo ở trang admin, tab Bàn.</Text>
        </View>
      }
      renderItem={({ item: table }) => {
        const session = table.session;
        const needsConfirm = Boolean(session && !session.confirmed);
        const busy = busyId === table.id;
        const tone = !session ? 'border-slate-200 bg-white' : needsConfirm ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50';
        const badge = !session
          ? { label: 'Trống', cls: 'bg-slate-100 text-slate-600' }
          : needsConfirm
            ? { label: 'Chờ xác nhận', cls: 'bg-amber-100 text-amber-800' }
            : session.status === 'payment_pending'
              ? { label: 'Chờ thanh toán', cls: 'bg-emerald-100 text-emerald-800' }
              : { label: 'Đang phục vụ', cls: 'bg-emerald-100 text-emerald-800' };
        return (
          <View className={`rounded-3xl border p-4 ${tone}`}>
            <View className="flex-row items-start justify-between gap-2">
              <View className="flex-1">
                <Text className="text-lg font-black text-slate-950">{table.label || table.tableCode}</Text>
                <Text className="text-xs font-semibold text-slate-500">
                  {[table.tableCode, table.area, table.seats ? `${table.seats} chỗ` : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text className={`overflow-hidden rounded-full px-2.5 py-1 text-[11px] font-black ${badge.cls}`}>{badge.label}</Text>
            </View>

            {session ? (
              <View className="mt-3 gap-1">
                <Text className="text-xs font-semibold text-slate-600">Bill {session.sessionCode} · Tổng {money(session.total, session.currency)}</Text>
                {session.balance.remaining > 0 ? (
                  <Text className="text-xs font-bold text-rose-700">Còn phải thu {money(session.balance.remaining, session.currency)}</Text>
                ) : null}
                {session.draftOrders > 0 ? (
                  <Text className="text-xs font-bold text-amber-800">{session.draftOrders} order chờ xác nhận (xem ở Công việc)</Text>
                ) : null}
                <Text className="text-xs text-slate-500">Hoạt động cuối: {idleText(session.lastActivityAt)}</Text>
                {session.idleWarnedAt ? <Text className="text-xs font-semibold text-amber-700">Đã cảnh báo bàn mở lâu</Text> : null}
              </View>
            ) : null}

            <View className="mt-3 gap-2">
              {permissions.canOpen && (!session || needsConfirm) ? (
                <ActionButton label={session ? 'Xác nhận bàn' : 'Mở bàn'} tone="emerald" busy={busy} onPress={() => openTable(table)} />
              ) : null}
              {session ? (
                <ActionButton
                  label={session.balance.remaining > 0 ? 'Thu tiền / xem bill' : 'Xem bill'}
                  tone={session.balance.remaining > 0 ? 'violet' : 'light'}
                  busy={false}
                  onPress={() => setBillTable(table)}
                />
              ) : null}
              {permissions.canClose && session && session.paymentStatus === 'paid' ? (
                <ActionButton label="Đóng bàn (đã thu đủ)" tone="dark" busy={busy} onPress={() => closeTable(table)} />
              ) : null}
            </View>
          </View>
        );
      }}
    />
  );
}

function BillView({ sessionId, title, hotelSlug, canCollect, onBack }: { sessionId: string; title: string; hotelSlug: string; canCollect: boolean; onBack: () => void }) {
  const [bill, setBill] = useState<DiningBill | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [method, setMethod] = useState<DiningPaymentMethodInput>('cash');
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [vietqr, setVietqr] = useState<DiningBillVietqr | null>(null);
  const [voidTarget, setVoidTarget] = useState<DiningBillPayment | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const mounted = useRef(true);

  const currency = bill?.currency ?? 'VND';
  const remaining = bill?.balance.remaining ?? 0;
  const closed = bill ? ['completed', 'cancelled'].includes(bill.status) : false;

  const applyBill = useCallback((data: DiningBill, resetAmount: boolean) => {
    setBill(data);
    if (resetAmount) setAmount(String(Math.max(0, data.balance.remaining)));
  }, []);

  const loadBill = useCallback(async (resetAmount: boolean) => {
    try {
      const { data } = await staffApi.diningBill(sessionId, { hotelSlug });
      if (mounted.current) applyBill(data, resetAmount);
      return data;
    } catch (error) {
      if (mounted.current) setMessage({ tone: 'error', text: errorText(error) });
      return null;
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [applyBill, hotelSlug, sessionId]);

  useEffect(() => {
    mounted.current = true;
    loadBill(true);
    return () => {
      mounted.current = false;
    };
  }, [loadBill]);

  // Đang hiện QR: hỏi lại bill mỗi 5 giây để thấy ngay khi tiền chuyển khoản về (webhook ghi vào bill).
  useEffect(() => {
    if (!vietqr) return;
    const timer = setInterval(async () => {
      const data = await loadBill(true);
      if (data && data.balance.remaining <= 0) {
        setVietqr(null);
        setMessage({ tone: 'ok', text: 'Đã nhận đủ tiền chuyển khoản.' });
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [vietqr, loadBill]);

  const change = useMemo(() => {
    const given = Number(received);
    const due = Number(amount);
    if (method !== 'cash' || !received || !Number.isFinite(given) || !Number.isFinite(due)) return null;
    return given - due;
  }, [received, amount, method]);

  async function submitPayment() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setMessage({ tone: 'error', text: ERROR_TEXT.INVALID_PAYMENT_AMOUNT });
    if (value > remaining) return setMessage({ tone: 'error', text: ERROR_TEXT.PAYMENT_EXCEEDS_BALANCE });
    if (change !== null && change < 0) return setMessage({ tone: 'error', text: 'Tiền khách đưa ít hơn số thu.' });
    setSaving(true);
    setMessage(null);
    try {
      const { data } = await staffApi.recordDiningPayment(sessionId, {
        hotelSlug,
        amount: value,
        method,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      });
      applyBill(data.session, true);
      setReceived('');
      setReference('');
      setNote('');
      setMessage({ tone: 'ok', text: data.session.balance.remaining <= 0 ? 'Đã thu đủ. Có thể đóng bàn.' : `Đã ghi ${money(value, currency)}.` });
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    } finally {
      setSaving(false);
    }
  }

  async function submitVoid() {
    if (!voidTarget) return;
    if (!voidReason.trim()) return setMessage({ tone: 'error', text: ERROR_TEXT.REFUND_REASON_REQUIRED });
    setSaving(true);
    setMessage(null);
    try {
      const { data } = await staffApi.voidDiningPayment(sessionId, voidTarget.id, { hotelSlug, reason: voidReason.trim() });
      applyBill(data.session, true);
      setVoidTarget(null);
      setVoidReason('');
      setMessage({ tone: 'ok', text: 'Đã huỷ khoản thu.' });
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    } finally {
      setSaving(false);
    }
  }

  async function showVietqr() {
    setSaving(true);
    setMessage(null);
    try {
      const { data } = await staffApi.diningBillVietqr(sessionId, { hotelSlug });
      if (!data.enabled) {
        setMessage({ tone: 'error', text: data.paid ? 'Bill đã trả đủ.' : 'Khách sạn chưa bật VietQR cho nhà hàng.' });
        return;
      }
      setVietqr(data);
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    } finally {
      setSaving(false);
    }
  }

  const items = bill?.orders.filter(order => !['cancelled', 'draft'].includes(order.status)).flatMap(order => order.items) ?? [];

  return (
    <ScrollView className="flex-1" contentContainerClassName="gap-3 p-4 pb-10" keyboardShouldPersistTaps="handled">
      <TouchableOpacity className="self-start rounded-2xl bg-white px-4 py-2" onPress={onBack}>
        <Text className="text-xs font-black text-slate-700">← Danh sách bàn</Text>
      </TouchableOpacity>
      <View>
        <Text className="text-xl font-black text-slate-950">Thu tiền · {title}</Text>
        {bill ? <Text className="text-xs font-semibold text-slate-500">Bill {bill.sessionCode}</Text> : null}
      </View>

      {message ? (
        <Text className={`rounded-2xl px-3 py-2 text-sm font-semibold ${message.tone === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
          {message.text}
        </Text>
      ) : null}

      {loading || !bill ? (
        <View className="items-center py-10">
          {loading ? <ActivityIndicator color="#7c3aed" /> : <Text className="text-sm text-slate-500">Không có dữ liệu bill.</Text>}
        </View>
      ) : (
        <>
          <View className="rounded-3xl bg-white p-4">
            {items.length === 0 ? (
              <Text className="text-sm text-slate-500">Chưa có món đã xác nhận.</Text>
            ) : (
              items.map(item => (
                <View key={item.id} className="flex-row justify-between gap-3 py-0.5">
                  <Text className="flex-1 text-sm text-slate-700">{itemName(item.itemSnapshot)} <Text className="text-slate-400">x{item.quantity}</Text></Text>
                  <Text className="text-sm font-semibold text-slate-800">{money(item.lineTotal, currency)}</Text>
                </View>
              ))
            )}
            <View className="mt-3 gap-1 border-t border-slate-100 pt-2">
              <Row label="Tiền món" value={money(bill.subtotal, currency)} />
              {Number(bill.discountTotal) > 0 ? <Row label="Giảm giá" value={`-${money(bill.discountTotal, currency)}`} /> : null}
              {Number(bill.serviceChargeTotal) > 0 ? (
                <Row label={`Phí phục vụ${bill.billingSnapshot?.serviceChargePercent ? ` ${bill.billingSnapshot.serviceChargePercent}%` : ''}`} value={money(bill.serviceChargeTotal, currency)} />
              ) : null}
              {Number(bill.vatTotal) > 0 ? (
                <Row
                  label={`VAT${bill.billingSnapshot?.vatPercent ? ` ${bill.billingSnapshot.vatPercent}%` : ''}${bill.billingSnapshot?.pricesIncludeVat ? ' (đã gồm trong giá)' : ''}`}
                  value={money(bill.vatTotal, currency)}
                />
              ) : null}
              {Number(bill.roundingTotal) !== 0 ? <Row label="Làm tròn" value={money(bill.roundingTotal, currency)} /> : null}
              <Row label="Tổng bill" value={money(bill.total, currency)} strong />
              <Row label="Đã thu" value={money(bill.paidTotal, currency)} />
              {bill.balance.overpaid > 0 ? (
                <Row label="Thu thừa (cần tra soát)" value={money(bill.balance.overpaid, currency)} strong tone="text-amber-700" />
              ) : (
                <Row label="Còn phải thu" value={money(remaining, currency)} strong tone={remaining > 0 ? 'text-rose-700' : 'text-emerald-700'} />
              )}
            </View>
          </View>

          {canCollect && !closed && remaining > 0 ? (
            <View className="gap-2 rounded-3xl border border-emerald-100 bg-emerald-50 p-4">
              <Text className="text-xs font-black uppercase text-emerald-700">Ghi khoản thu</Text>
              <View className="flex-row flex-wrap gap-2">
                {(['cash', 'card', 'bank_transfer', 'other'] as DiningPaymentMethodInput[]).map(value => (
                  <TouchableOpacity
                    key={value}
                    className={`rounded-2xl px-3 py-2 ${method === value ? 'bg-emerald-600' : 'bg-white'}`}
                    onPress={() => setMethod(value)}
                  >
                    <Text className={`text-xs font-black ${method === value ? 'text-white' : 'text-slate-600'}`}>{METHOD_LABEL[value]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Field value={amount} onChange={setAmount} placeholder="Số tiền thu" numeric />
              {method === 'cash' ? (
                <>
                  <Field value={received} onChange={setReceived} placeholder="Khách đưa (để tính tiền thối)" numeric />
                  {change !== null ? (
                    <Text className={`text-sm font-bold ${change < 0 ? 'text-rose-700' : 'text-slate-700'}`}>
                      {change < 0 ? `Thiếu ${money(-change, currency)}` : `Thối lại ${money(change, currency)}`}
                    </Text>
                  ) : null}
                </>
              ) : (
                <Field value={reference} onChange={setReference} placeholder={method === 'card' ? 'Mã giao dịch máy POS' : 'Mã giao dịch / nội dung chuyển khoản'} />
              )}
              <Field value={note} onChange={setNote} placeholder="Ghi chú (không bắt buộc)" />
              <View className="flex-row gap-2">
                <View className="flex-1"><ActionButton label="Ghi thu" tone="emerald" busy={saving} onPress={submitPayment} /></View>
                <View className="flex-1"><ActionButton label="VietQR cho khách" tone="violet" busy={saving} onPress={showVietqr} /></View>
              </View>
            </View>
          ) : null}

          {!canCollect && remaining > 0 ? (
            <Text className="text-xs font-semibold text-slate-500">Bạn không có quyền ghi thanh toán; nhờ thu ngân thu tiền.</Text>
          ) : null}

          {vietqr ? (
            <View className="items-center gap-2 rounded-3xl border border-violet-100 bg-white p-4">
              {vietqr.qrPayload ? (
                <QrMatrix value={vietqr.qrPayload} size={260} />
              ) : vietqr.qrImageUrl ? (
                <Image source={{ uri: vietqr.qrImageUrl }} style={{ width: 260, height: 260 }} resizeMode="contain" />
              ) : null}
              <Text className="text-lg font-black text-slate-950">{money(vietqr.amount, currency)}</Text>
              <Text className="text-xs font-semibold text-slate-600">{[vietqr.bankCode, vietqr.accountNo, vietqr.accountName].filter(Boolean).join(' · ')}</Text>
              <Text className="text-xs text-slate-500">Nội dung: <Text className="font-bold">{vietqr.transferContent}</Text></Text>
              <Text className="text-xs text-violet-700">Đang chờ tiền về, bill tự cập nhật khi ngân hàng báo.</Text>
              <TouchableOpacity onPress={() => setVietqr(null)}>
                <Text className="text-xs font-bold text-slate-500 underline">Ẩn QR</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <View className="gap-2 rounded-3xl bg-white p-4">
            <Text className="text-xs font-black uppercase text-slate-400">Các khoản đã ghi</Text>
            {bill.payments.length === 0 ? <Text className="text-sm text-slate-500">Chưa có khoản nào.</Text> : null}
            {bill.payments.map(payment => {
              const voided = Boolean(payment.metadata?.voidedByPaymentId);
              const canVoid = canCollect && !closed && payment.kind === 'payment' && payment.method !== 'qr' && !voided;
              return (
                <View key={payment.id} className="rounded-2xl bg-slate-50 px-3 py-2">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="flex-1 text-xs font-bold text-slate-800">
                      {KIND_LABEL[payment.kind] ?? payment.kind} · {METHOD_LABEL[payment.method] ?? payment.method} · {money(payment.amount, currency)}
                      {voided ? <Text className="text-rose-600"> (đã huỷ)</Text> : null}
                    </Text>
                    {canVoid ? (
                      <TouchableOpacity onPress={() => { setVoidTarget(payment); setVoidReason(''); }}>
                        <Text className="text-xs font-black text-rose-600">Huỷ</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text className="text-[11px] text-slate-500">
                    {[formatDateTime(payment.createdAt), payment.actor, payment.reference, payment.note].filter(Boolean).join(' · ')}
                  </Text>
                  {voidTarget?.id === payment.id ? (
                    <View className="mt-2 gap-2">
                      <Field value={voidReason} onChange={setVoidReason} placeholder="Lý do huỷ khoản thu (bắt buộc)" />
                      <View className="flex-row gap-2">
                        <View className="flex-1"><ActionButton label="Xác nhận huỷ" tone="rose" busy={saving} onPress={submitVoid} /></View>
                        <View className="flex-1"><ActionButton label="Thôi" tone="light" busy={false} onPress={() => setVoidTarget(null)} /></View>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </>
      )}
    </ScrollView>
  );
}

/** Vẽ QR từ ma trận điểm bằng View; gộp các ô đen liền nhau trên một hàng để giảm số View. */
function QrMatrix({ value, size }: { value: string; size: number }) {
  const rows = useMemo(() => {
    const qr = createQr(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const result: Array<Array<{ start: number; length: number }>> = [];
    for (let row = 0; row < count; row += 1) {
      const runs: Array<{ start: number; length: number }> = [];
      let col = 0;
      while (col < count) {
        if (qr.modules.get(row, col)) {
          const start = col;
          while (col < count && qr.modules.get(row, col)) col += 1;
          runs.push({ start, length: col - start });
        } else {
          col += 1;
        }
      }
      result.push(runs);
    }
    return { count, result };
  }, [value]);
  const quiet = 2;
  const cell = size / (rows.count + quiet * 2);
  return (
    <View style={{ width: size, height: size, backgroundColor: '#fff' }}>
      {rows.result.map((runs, row) =>
        runs.map(run => (
          <View
            key={`${row}-${run.start}`}
            style={{
              position: 'absolute',
              top: (row + quiet) * cell,
              left: (run.start + quiet) * cell,
              width: run.length * cell + 0.5,
              height: cell + 0.5,
              backgroundColor: '#000',
            }}
          />
        )),
      )}
    </View>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className={`${strong ? 'text-sm font-black' : 'text-xs font-semibold'} ${tone ?? 'text-slate-600'}`}>{label}</Text>
      <Text className={`${strong ? 'text-sm font-black' : 'text-xs font-semibold'} ${tone ?? 'text-slate-700'}`}>{value}</Text>
    </View>
  );
}

function Field({ value, onChange, placeholder, numeric }: { value: string; onChange: (value: string) => void; placeholder: string; numeric?: boolean }) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor="#94a3b8"
      keyboardType={numeric ? 'numeric' : 'default'}
      className="rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-slate-900"
    />
  );
}

function ActionButton({ label, tone, busy, onPress }: { label: string; tone: 'emerald' | 'violet' | 'dark' | 'light' | 'rose'; busy: boolean; onPress: () => void }) {
  const styles: Record<typeof tone, { bg: string; text: string }> = {
    emerald: { bg: 'bg-emerald-600', text: 'text-white' },
    violet: { bg: 'bg-violet-600', text: 'text-white' },
    dark: { bg: 'bg-slate-900', text: 'text-white' },
    light: { bg: 'bg-white border border-slate-200', text: 'text-slate-700' },
    rose: { bg: 'bg-rose-600', text: 'text-white' },
  };
  return (
    <TouchableOpacity disabled={busy} className={`items-center rounded-2xl px-4 py-3 ${styles[tone].bg} ${busy ? 'opacity-60' : ''}`} onPress={onPress}>
      <Text className={`text-sm font-black ${styles[tone].text}`}>{busy ? 'Đang xử lý...' : label}</Text>
    </TouchableOpacity>
  );
}
