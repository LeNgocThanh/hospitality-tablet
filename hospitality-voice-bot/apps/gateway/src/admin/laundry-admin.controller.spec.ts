import { BadRequestException } from '@nestjs/common';
import { LaundryAdminController, laundryApprovalLimit, laundryManualSettlement } from './laundry-admin.controller';

describe('laundryManualSettlement (C1, đợt 2b)', () => {
  it('giao dịch pending chưa có số tiền → ghi đúng số còn thiếu', () => {
    expect(laundryManualSettlement({ remaining: 100000 }, null)).toEqual({ record: 100000, shortfall: 0, overpaid: 0 });
  });

  it('nhận thiếu → ghi số thực nhận, báo phần thiếu', () => {
    expect(laundryManualSettlement({ remaining: 100000 }, '60000')).toEqual({ record: 60000, shortfall: 40000, overpaid: 0 });
  });

  it('nhận thừa → ghi số thực nhận, báo phần thừa', () => {
    expect(laundryManualSettlement({ remaining: 100000 }, '120000')).toEqual({ record: 120000, shortfall: 0, overpaid: 20000 });
  });

  it('webhook đã ghi tiền vào sổ → không ghi lại, chỉ xét phần còn thiếu', () => {
    expect(laundryManualSettlement({ remaining: 40000 }, '60000', true)).toEqual({ record: 0, shortfall: 40000, overpaid: 0 });
  });
});

describe('laundryApprovalLimit', () => {
  it('quản lý / quản trị nền tảng không bị giới hạn; staff bị giới hạn ở ngưỡng', () => {
    expect(laundryApprovalLimit({ permissions: ['billing:refund:approve'] }, 500000)).toBeNull();
    expect(laundryApprovalLimit({ type: 'env_admin', permissions: [] }, 500000)).toBeNull();
    expect(laundryApprovalLimit({ permissions: ['miniapp:laundry:payment:update'] }, 500000)).toBe(500000);
  });
});

describe('LaundryAdminController.confirmPaymentTransaction', () => {
  function setup(transaction: Record<string, any>, remaining = 100000, recordedRow: any = null) {
    const laundry = {
      getPaymentSummary: jest.fn().mockResolvedValue({ remaining }),
      findPaymentByQrReference: jest.fn().mockResolvedValue(recordedRow),
      recordPayment: jest.fn().mockResolvedValue({ status: 'recorded' }),
      writeOffShortfall: jest.fn().mockResolvedValue({}),
      getOrder: jest.fn().mockResolvedValue({ id: 'order-1', paymentStatus: 'paid' }),
    };
    const vietqr = {
      findTransaction: jest.fn().mockResolvedValue(transaction),
      confirmTransactionManually: jest.fn(async () => ({ ...transaction, status: 'manual_confirmed' })),
    };
    const notifications = { notifyLaundryOrderEvent: jest.fn().mockResolvedValue([]) };
    const hotels = { findBySlug: jest.fn().mockResolvedValue({ slug: 'hotel-a', settings: {} }) };
    const controller = new LaundryAdminController(laundry as any, vietqr as any, notifications as any, hotels as any, {} as any, {} as any);
    return { controller, laundry, vietqr };
  }
  const req = { user: { id: 'u1', email: 'staff@example.com', permissions: ['miniapp:laundry:payment:update'] } };

  it('giao dịch thiếu tiền: không ghi gì nếu staff chưa chấp nhận thiếu', async () => {
    const { controller, laundry, vietqr } = setup({ id: 't1', targetType: 'laundry_order', targetId: 'order-1', receivedAmount: '60000', status: 'partial' });
    await expect(controller.confirmPaymentTransaction('hotel-a', 't1', {}, req)).rejects.toThrow('PAYMENT_AMOUNT_SHORT');
    expect(vietqr.confirmTransactionManually).not.toHaveBeenCalled();
    expect(laundry.recordPayment).not.toHaveBeenCalled();
  });

  it('thiếu + chấp nhận thiếu: ghi số thực nhận và điều chỉnh phần thiếu', async () => {
    const { controller, laundry } = setup({ id: 't1', targetType: 'laundry_order', targetId: 'order-1', receivedAmount: '60000', status: 'partial', reference: 'LDABC' });
    const result = await controller.confirmPaymentTransaction('hotel-a', 't1', { acceptShortfall: true }, req);
    expect(result).toMatchObject({ recorded: 60000, shortfall: 40000, paymentStatus: 'paid' });
    expect(laundry.recordPayment.mock.calls[0][2]).toMatchObject({ amount: 60000, method: 'qr', reference: 'manual:t1' });
    expect(laundry.writeOffShortfall.mock.calls[0][2]).toMatchObject({ amount: 40000, approvalLimit: 500000 });
  });

  it('webhook đã ghi tiền: không ghi lại lần hai', async () => {
    const { controller, laundry } = setup({ id: 't1', targetType: 'laundry_order', targetId: 'order-1', providerTransactionId: 'sepay:1', receivedAmount: '100000', status: 'overpaid' }, 0, { id: 'p1' });
    await controller.confirmPaymentTransaction('hotel-a', 't1', {}, req);
    expect(laundry.recordPayment).not.toHaveBeenCalled();
    expect(laundry.writeOffShortfall).not.toHaveBeenCalled();
  });

  it('chỉ xác nhận giao dịch của laundry', async () => {
    const { controller } = setup({ id: 't1', targetType: 'dining_session', targetId: 'ds-1' });
    await expect(controller.confirmPaymentTransaction('hotel-a', 't1', {}, req)).rejects.toBeInstanceOf(BadRequestException);
  });
});
