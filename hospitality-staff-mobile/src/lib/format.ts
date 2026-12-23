export function formatDateTime(value?: string) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export function itemTypeLabel(type: string) {
  const labels: Record<string, string> = {
    service_submission: 'Dịch vụ',
    food_order: 'Đặt món',
    laundry_order: 'Giặt là',
    transport_request: 'Đặt xe',
    maintenance_ticket: 'Bảo trì',
    lost_found_case: 'Lost & Found',
  };
  return labels[type] ?? type;
}

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    draft: 'Chờ xác nhận',
    submitted: 'Mới gửi',
    accepted: 'Đã nhận',
    ready: 'Sẵn sàng',
    served: 'Đã phục vụ',
    acknowledged: 'Đã nhận',
    processing: 'Đang xử lý',
    awaiting_guest: 'Chờ khách xác nhận giá',
    inspected: 'Đã lấy & kiểm đồ',
    delivered: 'Đã trả đồ',
    preparing: 'Đang chuẩn bị',
    completed: 'Hoàn tất',
    cancelled: 'Đã hủy',
    searching_partner: 'Tìm nhà xe',
    inspection_started: 'Đang kiểm tra',
    searching: 'Đang tìm',
  };
  return labels[status] ?? status;
}

export function slaLabel(state?: string) {
  if (state === 'overdue') return 'Quá hạn';
  if (state === 'warning') return 'Sắp hạn';
  return 'Đúng hạn';
}
