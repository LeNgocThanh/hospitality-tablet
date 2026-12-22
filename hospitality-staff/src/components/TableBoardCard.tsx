import { Armchair, RefreshCw } from 'lucide-react';
import { Card, Button } from '@hospitality/ui';
import { type RestaurantTableBoardRow } from '../api/client';

interface TableBoardCardProps {
  tables: RestaurantTableBoardRow[];
  loading: boolean;
  openingId: string;
  canOpen: boolean;
  canClose: boolean;
  onRefresh: () => void;
  onOpen: (table: RestaurantTableBoardRow) => void;
  onClose: (table: RestaurantTableBoardRow) => void;
  onCollect: (table: RestaurantTableBoardRow) => void;
}

function formatMoney(value: number | string, currency = 'VND') {
  return `${Number(value || 0).toLocaleString('vi-VN')} ${currency}`;
}

function idleText(lastActivityAt?: string) {
  if (!lastActivityAt) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(lastActivityAt).getTime()) / 60000));
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  return `${hours} giờ ${minutes % 60} phút trước`;
}

/**
 * Bảng bàn cho staff nhà hàng: bàn trống/đang mở, order chờ xác nhận, tiền còn phải thu.
 * "Mở bàn" tạo/xác nhận bill bàn; sau đó order khách quét QR gửi vào thẳng bếp.
 */
export function TableBoardCard({ tables, loading, openingId, canOpen, canClose, onRefresh, onOpen, onClose, onCollect }: TableBoardCardProps) {
  return (
    <Card className="premium-card glass-panel p-6 shadow-xl">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/25">
            <Armchair className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-slate-900">Bàn nhà hàng</h2>
            <p className="text-sm font-medium text-slate-500">
              Mở bàn khi khách ngồi. Bàn chưa mở thì order đầu tiên của khách phải được xác nhận.
            </p>
          </div>
        </div>
        <Button
          onClick={onRefresh}
          loading={loading}
          className="cursor-pointer rounded-xl bg-white text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" /> Làm mới
        </Button>
      </div>

      {tables.length === 0 ? (
        <p className="py-8 text-center text-sm font-semibold text-slate-500">
          {loading ? 'Đang tải danh sách bàn...' : 'Chưa có bàn nào đang hoạt động.'}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map(table => {
            const session = table.session;
            const needsConfirm = Boolean(session && !session.confirmed);
            return (
              <div
                key={table.id}
                className={[
                  'rounded-2xl border p-4 shadow-sm',
                  !session
                    ? 'border-slate-200 bg-white'
                    : needsConfirm
                      ? 'border-amber-200 bg-amber-50/60'
                      : 'border-emerald-200 bg-emerald-50/50',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-black text-slate-900">{table.label || table.tableCode}</p>
                    <p className="text-xs font-semibold text-slate-500">
                      {[table.tableCode, table.area, table.seats ? `${table.seats} chỗ` : null].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span
                    className={[
                      'rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase',
                      !session
                        ? 'bg-slate-100 text-slate-600'
                        : needsConfirm
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800',
                    ].join(' ')}
                  >
                    {!session ? 'Trống' : needsConfirm ? 'Chờ xác nhận' : session.status === 'payment_pending' ? 'Chờ thanh toán' : 'Đang phục vụ'}
                  </span>
                </div>

                {session && (
                  <div className="mt-3 space-y-1 text-xs font-semibold text-slate-600">
                    <p>Bill {session.sessionCode} · Tổng {formatMoney(session.total, session.currency)}</p>
                    {session.balance.remaining > 0 && (
                      <p className="text-rose-700">Còn phải thu {formatMoney(session.balance.remaining, session.currency)}</p>
                    )}
                    {session.draftOrders > 0 && (
                      <p className="text-amber-800">{session.draftOrders} order chờ xác nhận (xem ở Hộp việc)</p>
                    )}
                    <p className="text-slate-500">Hoạt động cuối: {idleText(session.lastActivityAt)}</p>
                    {session.idleWarnedAt && <p className="text-amber-700">Đã cảnh báo bàn mở lâu</p>}
                  </div>
                )}

                {canOpen && (!session || needsConfirm) && (
                  <Button
                    onClick={() => onOpen(table)}
                    loading={openingId === table.id}
                    className="mt-3 w-full cursor-pointer rounded-xl bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    {session ? 'Xác nhận bàn' : 'Mở bàn'}
                  </Button>
                )}

                {session && (
                  <Button
                    onClick={() => onCollect(table)}
                    className={[
                      'mt-2 w-full cursor-pointer rounded-xl text-xs font-extrabold',
                      session.balance.remaining > 0 ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50',
                    ].join(' ')}
                  >
                    {session.balance.remaining > 0 ? 'Thu tiền / xem bill' : 'Xem bill'}
                  </Button>
                )}

                {canClose && session && session.paymentStatus === 'paid' && (
                  <Button
                    onClick={() => onClose(table)}
                    loading={openingId === table.id}
                    className="mt-2 w-full cursor-pointer rounded-xl bg-slate-800 text-xs font-extrabold text-white hover:bg-slate-900"
                  >
                    Đóng bàn (đã thu đủ)
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
