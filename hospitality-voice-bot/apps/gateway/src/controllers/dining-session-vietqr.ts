import { VietqrService } from '@app/vietqr';

type SessionForVietqr = {
  id: string;
  sessionCode: string;
  currency: string;
  tableCode?: string;
  roomNumber?: string;
  balance: { remaining: number; overpaid: number };
};

/**
 * Mã VietQR cho số còn phải trả của bill, dùng chung cho app khách và staff app.
 * Bill đã trả đủ thì không sinh QR. Khi hotel bật VietQR, tạo/cập nhật giao dịch chờ tiền về để webhook khớp.
 */
export async function diningSessionVietqr(vietqr: VietqrService, hotel: { slug: string; settings?: any }, session: SessionForVietqr) {
  const remaining = session.balance.remaining;
  if (remaining <= 0) return { enabled: false, paid: true, overpaid: session.balance.overpaid };
  const paymentRequest = vietqr.createPaymentRequest(hotel.settings?.restaurant?.vietqr, {
    amount: remaining,
    currency: session.currency,
    reference: session.sessionCode,
  });
  if (!paymentRequest.enabled) return paymentRequest;
  const transaction = await vietqr.createOrUpdatePendingTransaction({
    hotelId: hotel.slug,
    targetType: 'dining_session',
    targetId: session.id,
    reference: session.sessionCode,
    expectedAmount: remaining,
    currency: session.currency,
    transferContent: paymentRequest.transferContent,
    source: 'vietqr',
    metadata: { tableCode: session.tableCode, roomNumber: session.roomNumber },
  });
  return { ...paymentRequest, transactionId: transaction.id, transactionStatus: transaction.status };
}
