import { ForbiddenException } from '@nestjs/common';
import { DEFAULT_HOTEL_BILLING_POLICY } from '@app/billing';
import { LaundryService } from './laundry.service';
import { LaundryOrder } from './entities/laundry.entity';

/** Order + sổ giữ trong bộ nhớ, để chạy đúng các bước khoá → ghi sổ → tính lại trạng thái. */
function setup(order: Record<string, any> = {}, options: { openOtherCharges?: number } = {}) {
  const stored: Record<string, any> = {
    id: 'order-1', hotelId: 'hotel-a', orderCode: 'LDABCDEFGH', status: 'delivered', total: '200000.00', currency: 'VND',
    roomNumber: '1203', paymentStatus: 'unpaid', metadata: {}, ...order,
  };
  const rows: any[] = [];
  const logs: any[] = [];
  const ledger = {
    listForTarget: jest.fn(async () => rows.slice()),
    findQrReference: jest.fn(async (_hotelId: string, reference: string) => rows.find(row => row.method === 'qr' && row.reference === reference) ?? null),
    record: jest.fn(async (_manager: any, input: any) => {
      const row = { id: `p${rows.length + 1}`, ...input, amount: Number(input.amount).toFixed(2), metadata: input.metadata ?? {}, createdAt: input.createdAt ?? new Date() };
      rows.push(row);
      return row;
    }),
    markMetadata: jest.fn(async (_manager: any, row: any, patch: any) => { row.metadata = { ...row.metadata, ...patch }; }),
    openRoomChargeTotal: jest.fn(async () => options.openOtherCharges ?? 0),
  };
  const lockedFind = jest.fn(async (_query: any) => stored);
  const manager = {
    transaction: jest.fn(async (fn: any) => fn({
      getRepository: (entity: any) => entity === LaundryOrder
        ? { findOne: lockedFind, save: jest.fn(async (value: any) => Object.assign(stored, value)) }
        : { create: (value: any) => value, save: jest.fn(async (value: any) => logs.push(value)) },
    })),
  };
  const orderRepo = { manager, findOne: jest.fn(async () => stored) };
  const repo = { find: jest.fn(async () => []) };
  const service = new LaundryService({} as any, {} as any, {} as any, orderRepo as any, repo as any, repo as any, ledger as any);
  return { service, stored, rows, logs, ledger, lockedFind };
}

describe('Thu tiền laundry qua sổ (đợt 2b)', () => {
  it('thu thiếu → partial, thu nốt (mặc định số còn thiếu) → paid; ghi log trạng thái thanh toán', async () => {
    const { service, stored, rows, logs, lockedFind } = setup();
    const first = await service.recordPayment('hotel-a', 'order-1', { amount: 150000, method: 'qr', reference: 'BANK-1', actor: 'vietqr' });
    expect(first).toMatchObject({ status: 'recorded', remainingBefore: 200000 });
    expect(lockedFind.mock.calls[0][0]).toMatchObject({ lock: { mode: 'pessimistic_write' } });
    expect(stored).toMatchObject({ paymentStatus: 'partial', paidTotal: '150000.00' });
    await service.recordPayment('hotel-a', 'order-1', { method: 'cash', actor: 'lễ tân' });
    expect(rows[1]).toMatchObject({ kind: 'payment', method: 'cash', amount: '50000.00' });
    expect(stored).toMatchObject({ paymentStatus: 'paid', paidTotal: '200000.00', paymentMethod: 'cash' });
    expect(logs.map(log => log.toStatus)).toEqual(['payment.partial', 'payment.paid']);
  });

  it('thu tay không được vượt số còn thiếu', async () => {
    const { service } = setup();
    await expect(service.recordPayment('hotel-a', 'order-1', { amount: 250000, method: 'cash', rejectOverBalance: true }))
      .rejects.toThrow('PAYMENT_EXCEEDS_BALANCE');
  });

  it('một mã giao dịch QR chỉ ghi một lần', async () => {
    const { service, rows } = setup();
    await service.recordPayment('hotel-a', 'order-1', { amount: 200000, method: 'qr', reference: 'BANK-1' });
    expect(await service.recordPayment('hotel-a', 'order-1', { amount: 200000, method: 'qr', reference: 'BANK-1' })).toMatchObject({ status: 'duplicate' });
    expect(rows).toHaveLength(1);
  });

  it('thiếu trong tolerance → ghi điều chỉnh phần thiếu, paid', async () => {
    const { service, stored, rows } = setup();
    const result = await service.recordPayment('hotel-a', 'order-1', { amount: 199000, method: 'qr', reference: 'BANK-2', writeOffShortfallUpTo: 2000 });
    expect(result).toMatchObject({ writtenOff: 1000 });
    expect(rows[1]).toMatchObject({ kind: 'adjustment', amount: '1000.00' });
    expect(stored.paymentStatus).toBe('paid');
  });

  it('đơn đã huỷ: thu tay bị chặn; tiền QR về vẫn ghi và đơn thành refund_due', async () => {
    const { service, stored } = setup({ status: 'cancelled', paymentStatus: 'voided' });
    await expect(service.recordPayment('hotel-a', 'order-1', { method: 'cash' })).rejects.toThrow('LAUNDRY_ORDER_CANCELLED');
    await service.recordPayment('hotel-a', 'order-1', { amount: 200000, method: 'qr', reference: 'BANK-3', allowCancelled: true });
    expect(stored.paymentStatus).toBe('refund_due');
  });
});

describe('Hoàn tiền (đợt 2b)', () => {
  async function paidSetup() {
    const ctx = setup();
    await ctx.service.recordPayment('hotel-a', 'order-1', { amount: 200000, method: 'cash' });
    return ctx;
  }

  it('bắt buộc lý do, không quá số đã thu', async () => {
    const { service } = await paidSetup();
    await expect(service.refundPayment('hotel-a', 'order-1', { amount: 1000, reason: '  ' })).rejects.toThrow('REFUND_REASON_REQUIRED');
    await expect(service.refundPayment('hotel-a', 'order-1', { amount: 300000, reason: 'hỏng áo' })).rejects.toThrow('REFUND_EXCEEDS_PAID');
  });

  it('vượt ngưỡng mà không phải quản lý → REFUND_NEEDS_MANAGER_APPROVAL; quản lý (null) thì được', async () => {
    const { service, stored } = await paidSetup();
    await expect(service.refundPayment('hotel-a', 'order-1', { amount: 150000, reason: 'bồi thường', approvalLimit: 100000 }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await service.refundPayment('hotel-a', 'order-1', { amount: 80000, reason: 'bồi thường', approvalLimit: 100000 });
    expect(stored).toMatchObject({ paymentStatus: 'partial', paidTotal: '120000.00' });
    await service.refundPayment('hotel-a', 'order-1', { amount: 120000, reason: 'hoàn hết', approvalLimit: null });
    expect(stored.paymentStatus).toBe('refunded');
  });

  it('huỷ đúng một khoản thu nhập nhầm, mỗi khoản chỉ huỷ một lần', async () => {
    const { service, rows, stored } = await paidSetup();
    await service.refundPayment('hotel-a', 'order-1', { voidPaymentId: 'p1', reason: 'nhập nhầm' });
    expect(rows[1]).toMatchObject({ kind: 'refund', amount: '-200000.00', method: 'cash', reference: 'void:p1' });
    expect(rows[0].metadata.voidedByPaymentId).toBe('p2');
    expect(stored.paymentStatus).toBe('refunded');
    await expect(service.refundPayment('hotel-a', 'order-1', { voidPaymentId: 'p1', reason: 'lại' })).rejects.toThrow('LAUNDRY_PAYMENT_ALREADY_VOIDED');
  });
});

describe('Ghi vào phòng (đợt 2b, Q35)', () => {
  const policy = DEFAULT_HOTEL_BILLING_POLICY;

  it('phòng chưa xác thực thì chặn; staff xác nhận phòng thì ghi được và lưu người xác nhận', async () => {
    const { service, stored, rows } = setup();
    await expect(service.chargeToRoom('hotel-a', 'order-1', { policy })).rejects.toThrow('ROOM_NOT_VERIFIED');
    await service.chargeToRoom('hotel-a', 'order-1', { policy, verifyRoom: true, actor: 'lễ tân A' });
    expect(rows[0]).toMatchObject({ kind: 'room_charge', method: 'room', amount: '200000.00', roomNumber: '1203' });
    expect(stored).toMatchObject({ paymentStatus: 'room_charged', roomChargeOpen: '200000.00' });
    expect(stored.metadata).toMatchObject({ roomVerified: true, roomVerifiedBy: 'lễ tân A' });
  });

  it('đơn đặt từ key gắn phòng: ghi luôn; không có phòng hoặc tắt ghi phòng thì chặn', async () => {
    const verified = setup({ metadata: { roomVerified: true } });
    await verified.service.chargeToRoom('hotel-a', 'order-1', { policy });
    expect(verified.stored.paymentStatus).toBe('room_charged');
    const noRoom = setup({ roomNumber: null });
    await expect(noRoom.service.chargeToRoom('hotel-a', 'order-1', { policy, verifyRoom: true })).rejects.toThrow('ROOM_CHARGE_NO_ROOM');
    await expect(verified.service.chargeToRoom('hotel-a', 'order-1', { policy: { ...policy, roomCharge: { enabled: false, limitPerRoom: 0 } } }))
      .rejects.toThrow('ROOM_CHARGE_DISABLED');
  });

  it('vượt hạn mức của phòng (tính cả khoản đang mở khác) thì chặn', async () => {
    const { service } = setup({ metadata: { roomVerified: true } }, { openOtherCharges: 4_900_000 });
    await expect(service.chargeToRoom('hotel-a', 'order-1', { policy })).rejects.toThrow('ROOM_CHARGE_LIMIT_EXCEEDED');
  });

  it('lễ tân thu lúc checkout → paid; huỷ ghi phòng cần lý do', async () => {
    const { service, stored, rows } = setup({ metadata: { roomVerified: true } });
    await service.chargeToRoom('hotel-a', 'order-1', { policy });
    await expect(service.voidRoomCharge('hotel-a', 'order-1', { reason: '' })).rejects.toThrow('REFUND_REASON_REQUIRED');
    const settled = await service.settleRoomCharge('hotel-a', 'order-1', { method: 'card', actor: 'lễ tân' });
    expect(settled).toEqual({ settled: 200000, orderId: 'order-1' });
    expect(rows[1]).toMatchObject({ kind: 'room_settlement', method: 'card', roomNumber: '1203' });
    expect(stored).toMatchObject({ paymentStatus: 'paid', roomChargeOpen: '0.00', paidTotal: '200000.00' });
  });

  it('huỷ khoản ghi phòng → đơn hết khoản treo', async () => {
    const { service, stored } = setup({ metadata: { roomVerified: true } });
    await service.chargeToRoom('hotel-a', 'order-1', { policy });
    await service.voidRoomCharge('hotel-a', 'order-1', { reason: 'khách trả tiền mặt', approvalLimit: null });
    expect(stored).toMatchObject({ roomChargeOpen: '0.00', paymentStatus: 'refunded' });
  });
});

describe('Chuyển cờ thanh toán cũ sang sổ (đợt 2b, điểm 5)', () => {
  function migrationSetup(order: Record<string, any>) {
    const ctx = setup(order);
    const qb: any = {};
    for (const method of ['where', 'andWhere', 'orderBy', 'limit']) qb[method] = jest.fn(() => qb);
    qb.getMany = jest.fn(async () => [ctx.stored]);
    (ctx.service as any).orderRepo.createQueryBuilder = jest.fn(() => qb);
    return ctx;
  }

  it('order paid cũ → một dòng payment bằng tổng, ngày = lúc trả; chạy lại không trùng', async () => {
    const paidAt = new Date('2026-11-02T03:00:00Z');
    const { service, rows, stored } = migrationSetup({ paymentStatus: 'paid', paymentMethod: 'bank_transfer', paidAt, paidTotal: '0' });
    expect(await service.migrateLegacyPaymentFlags()).toBe(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'payment', amount: '200000.00', method: 'bank_transfer', createdAt: paidAt, metadata: { migratedFrom: 'payment_status_flag' } });
    expect(stored).toMatchObject({ paymentStatus: 'paid', paidTotal: '200000.00' });
    expect(stored.metadata.ledgerMigratedAt).toBeTruthy();
    expect(await service.migrateLegacyPaymentFlags()).toBe(0);
    expect(rows).toHaveLength(1);
  });

  it('order refunded cũ → payment + refund, vẫn là refunded', async () => {
    const { service, rows, stored } = migrationSetup({ paymentStatus: 'refunded', paymentMethod: 'room_charge', paidTotal: '0', updatedAt: new Date() });
    await service.migrateLegacyPaymentFlags();
    expect(rows.map(row => [row.kind, row.amount, row.method])).toEqual([['payment', '200000.00', 'other'], ['refund', '-200000.00', 'other']]);
    expect(stored.paymentStatus).toBe('refunded');
  });
});
