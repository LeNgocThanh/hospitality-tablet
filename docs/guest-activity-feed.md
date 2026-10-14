# Guest Activity Feed / Mini-app Adapter

## Mục tiêu

Tablet không nên có drawer riêng cho từng loại dữ liệu như service submission, food order, tour booking... Thay vào đó, tablet dùng một lớp hiển thị chung gọi là `Guest Activity Feed`.

Feed này giúp khách xem:

- yêu cầu/dịch vụ đang thực hiện
- order/dịch vụ đã kết thúc gần đây
- trạng thái cuối cùng
- tóm tắt nhanh
- ghi chú, tổng tiền nếu có
- chi tiết dòng món với food order nếu có
- deep link để mở chi tiết trong app con nếu cần

## Endpoint tablet dùng

```http
GET /v1/hotel/activities/my-recent?sessionId=<session>&tableCode=<table>&endedDays=2
X-API-Key: <tablet_api_key>
```

Endpoint hiện gom:

- `ServiceSubmission`
- `FoodOrder`
- `LaundryOrder`

Quy tắc:

- Luôn lấy activity active.
- Lấy activity ended trong `endedDays` ngày gần nhất, mặc định 2 ngày.
- Filter theo API key hiện tại, `sessionId`, hoặc `tableCode` nếu có.

## Contract chung

Mỗi app con khi muốn hiện trong tablet/admin activity feed nên được backend adapter map về dạng:

```ts
type GuestActivity = {
  id: string;
  sourceId: string;
  type: 'service_submission' | 'food_order' | 'laundry_order' | string;
  category?: string;
  hotelId: string;
  title: string;
  status: string;
  statusLabel?: string;
  statusGroup: 'active' | 'ended' | 'error';
  summary?: string;
  note?: string;
  items?: Array<{
    id: string;
    itemId: string;
    itemSnapshot?: Record<string, any>;
    quantity: number;
    unitPrice?: string;
    lineTotal?: string;
    note?: string;
    options?: Record<string, any>;
  }>;
  totalAmount?: number;
  currency?: string;
  sourceApiKeyId?: string;
  sourceApiKeyLabel?: string;
  sessionId?: string;
  tableCode?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
  submittedAt?: string | Date;
  canCancel?: boolean;
  deepLink?: {
    kind: string;
    id: string;
    [key: string]: any;
  };
  raw?: any;
};
```

## Trạng thái active/ended

Mỗi module có status riêng, nhưng adapter phải map về nhóm chung:

- `active`: khách còn cần theo dõi.
- `ended`: đã hoàn tất/hủy/thanh toán.
- `error`: lỗi hoặc thất bại.

Ví dụ service submission:

- Active: `submitted`, `acknowledged`, `processing`, `sent`, `failed`.
- Ended: `completed`, `cancelled`.

Ví dụ food order:

- Active: `submitted`, `accepted`, `preparing`, `ready`, `served`.
- Ended: `completed`, `cancelled`. Thanh toán dùng `paymentStatus` riêng.

Food order nên trả kèm `items` để tablet hiển thị lại khách đã đặt món gì:

- tên món lấy từ `itemSnapshot.name`.
- số lượng lấy từ `quantity`.
- size/topping/options lấy từ `itemSnapshot.appliedOptions` hoặc `options`.
- ghi chú từng món lấy từ `note`.
- thành tiền dòng lấy từ `lineTotal`.

Laundry order nên trả kèm `lines` hoặc `items` đã map về contract chung để tablet hiển thị:

- tên đồ giặt lấy từ `itemSnapshot.name`.
- loại giặt lấy từ `serviceType`.
- số lượng lấy từ `quantity`.
- ghi chú từng dòng lấy từ `note`.
- thành tiền dòng lấy từ `lineTotal`.

## Tracking theo API key/tablet

Giai đoạn hiện tại chưa bắt buộc user/staff login. Vì vậy app con cần lưu tracking tối thiểu:

- `hotelId`
- `sourceApiKeyId`
- `sourceApiKeyLabel`
- `sourceApiKeyType`
- `sessionId` nếu app được mở từ tablet/chat
- `tableCode` nếu app gắn với bàn

Nếu module chưa có cột riêng, có thể lưu trong `metadata`.

## Quy tắc thêm mini-app mới

Khi thêm app mới:

1. App/module lưu dữ liệu nghiệp vụ riêng.
2. App/module lưu tracking theo API key/session/table.
3. Backend thêm adapter map dữ liệu về `GuestActivity`.
4. Tablet render theo contract chung; nếu có `items`, hiển thị như danh sách chi tiết trong activity card.
5. Nếu cần chi tiết riêng, dùng `deepLink.kind` để mở app con.

## Không nên làm

- Không tạo drawer riêng cho từng app con trong tablet nếu không thật cần.
- Không chỉ lưu trạng thái trong text note.
- Không phụ thuộc vào user/staff khi giai đoạn đầu vẫn tracking theo API key/tablet.
- Không để app con chỉ dùng `.env` riêng khi mở từ tablet; tablet phải truyền runtime `apiUrl`, `apiKey`, `hotelId`, `sessionId`.
