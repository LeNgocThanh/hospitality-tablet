import { BadRequestException } from '@nestjs/common';
import { LaundryAdminController, laundryManualSettlement } from './laundry-admin.controller';

describe('laundryManualSettlement (C1)', () => {
  it('chưa ghi nhận số tiền (pending) → đánh dấu đã trả', () => {
    expect(laundryManualSettlement({ total: '100000', paymentStatus: 'unpaid' }, null)).toEqual({ markPaid: true, shortfall: 0, overpaid: 0 });
  });

  it('nhận thiếu → báo phần thiếu', () => {
    expect(laundryManualSettlement({ total: '100000', paymentStatus: 'unpaid' }, '60000')).toEqual({ markPaid: true, shortfall: 40000, overpaid: 0 });
  });

  it('nhận thừa → đã trả, báo phần thừa', () => {
    expect(laundryManualSettlement({ total: '100000', paymentStatus: 'unpaid' }, '120000')).toEqual({ markPaid: true, shortfall: 0, overpaid: 20000 });
  });

  it('order đã trả → không đổi trạng thái', () => {
    expect(laundryManualSettlement({ total: '100000', paymentStatus: 'paid' }, '50000')).toEqual({ markPaid: false, shortfall: 0, overpaid: 50000 });
  });
});

describe('LaundryAdminController.confirmPaymentTransaction', () => {
  function setup(transaction: Record<string, any>, order: Record<string, any> = { id: 'order-1', total: '100000', currency: 'VND', paymentStatus: 'unpaid' }) {
    const laundry = { getOrder: jest.fn().mockResolvedValue(order), updatePaymentStatus: jest.fn().mockResolvedValue({}) };
    const vietqr = {
      findTransaction: jest.fn().mockResolvedValue(transaction),
      confirmTransactionManually: jest.fn(async () => ({ ...transaction, status: 'manual_confirmed' })),
    };
    const notifications = { notifyLaundryOrderEvent: jest.fn().mockResolvedValue([]) };
    const controller = new LaundryAdminController(laundry as any, vietqr as any, notifications as any);
    return { controller, laundry, vietqr };
  }
  const req = { user: { id: 'u1', email: 'staff@example.com' } };

  it('giao dịch thiếu tiền: không xác nhận nếu staff chưa chấp nhận thiếu', async () => {
    const { controller, laundry, vietqr } = setup({ id: 't1', targetType: 'laundry_order', targetId: 'order-1', receivedAmount: '60000', status: 'partial' });
    await expect(controller.confirmPaymentTransaction('hotel-a', 't1', {}, req)).rejects.toThrow('PAYMENT_AMOUNT_SHORT');
    expect(vietqr.confirmTransactionManually).not.toHaveBeenCalled();
    expect(laundry.updatePaymentStatus).not.toHaveBeenCalled();
  });

  it('giao dịch thiếu tiền + chấp nhận thiếu: đánh dấu đã trả, ghi chú phần thiếu', async () => {
    const { controller, laundry } = setup({ id: 't1', targetType: 'laundry_order', targetId: 'order-1', receivedAmount: '60000', status: 'partial' });
    const result = await controller.confirmPaymentTransaction('hotel-a', 't1', { acceptShortfall: true }, req);
    expect(result).toMatchObject({ orderMarkedPaid: true, shortfall: 40000 });
    expect(laundry.updatePaymentStatus.mock.calls[0][3].note).toContain('Chấp nhận thiếu 40000');
  });

  it('chỉ xác nhận giao dịch của laundry', async () => {
    const { controller } = setup({ id: 't1', targetType: 'dining_session', targetId: 'ds-1' });
    await expect(controller.confirmPaymentTransaction('hotel-a', 't1', {}, req)).rejects.toBeInstanceOf(BadRequestException);
  });
});
