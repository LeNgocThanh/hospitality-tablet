# VietQR Payment

VietQR là lựa chọn thanh toán tuỳ chọn cho Food Order và Laundry. Khách sạn có thể bật/tắt theo từng nghiệp vụ; khi tắt, hệ thống vẫn dùng quy trình thanh toán tay như hiện tại.

## Nguyên tắc

- Cấu hình nằm trong hotel settings, nhưng backend tách riêng module `@app/vietqr` để dùng lại cho nhiều nghiệp vụ sau này.
- Food-order/laundry chỉ hiển thị QR khi khách sạn bật VietQR và cấu hình đủ tài khoản nhận tiền.
- QR dùng mã bill/dining session hoặc mã order laundry làm nội dung chuyển khoản để webhook/batch reconcile có thể match đúng nghiệp vụ.
- Khi khách mở QR, backend tạo hoặc cập nhật `payment_transactions` trạng thái `pending`.
- Khi webhook hoặc batch reconcile xác nhận đúng số tiền, backend tự cập nhật thanh toán của bill/order liên quan.
- Nếu khách chuyển thiếu/thừa, giao dịch chuyển sang `amount_mismatch`, chưa tự ghi nhận payment; admin/staff cần xác nhận tay nếu thực tế hợp lệ.
- Nếu chưa có Casso/SePay/API ngân hàng, khách sạn vẫn dùng quy trình ghi nhận thanh toán tay như cũ.

## Hotel settings

```json
{
  "restaurant": {
    "vietqr": {
      "enabled": true,
      "provider": "generic",
      "bankCode": "VCB",
      "accountNo": "0123456789",
      "accountName": "CONG TY ABC",
      "template": "compact2",
      "descriptionPrefix": "FOOD",
      "webhookSecret": "secret-tu-chon"
    }
  },
  "laundry": {
    "vietqr": {
      "enabled": true,
      "provider": "generic",
      "bankCode": "VCB",
      "accountNo": "0123456789",
      "accountName": "CONG TY ABC",
      "template": "compact2",
      "descriptionPrefix": "LAUNDRY",
      "webhookSecret": "secret-tu-chon"
    }
  }
}
```

Ý nghĩa:

- `enabled`: bật/tắt VietQR cho khách sạn.
- `provider`: kiểu parse webhook, gồm `generic`, `casso`, `sepay`.
- `bankCode`: mã ngân hàng theo VietQR.
- `accountNo`: số tài khoản nhận tiền.
- `accountName`: tên chủ tài khoản hiển thị trên QR.
- `template`: template ảnh QR của `img.vietqr.io`, mặc định `compact2`.
- `descriptionPrefix`: tiền tố nội dung chuyển khoản, mặc định `FOOD` cho restaurant và `LAUNDRY` cho laundry.
- `webhookSecret`: secret xác thực webhook, gửi qua query `?secret=` hoặc header `x-vietqr-secret`.

## Guest API

```http
GET /v1/restaurant/dining-sessions/:id/vietqr
X-API-Key: <tablet_or_food_order_key>
```

```http
GET /v1/laundry/orders/:id/vietqr
X-API-Key: <tablet_or_laundry_key>
```

Response khi tắt:

```json
{ "enabled": false }
```

Response khi bật:

```json
{
  "enabled": true,
  "bankCode": "VCB",
  "accountNo": "0123456789",
  "accountName": "CONG TY ABC",
  "amount": 70000,
  "currency": "VND",
  "reference": "DS-ABC123",
  "transactionId": "uuid-payment-transaction",
  "transactionStatus": "pending",
  "transferContent": "FOOD DS-ABC123 A01",
  "qrImageUrl": "https://img.vietqr.io/image/..."
}
```

Với laundry, `reference` là mã order dạng `LD-...` và `transferContent` mặc định dạng `LAUNDRY LD-...`.

## Webhook xác nhận thanh toán

Endpoint canonical dùng chung handler:

```http
POST /v1/vietqr/restaurant/webhook/:hotelId?secret=<webhookSecret>
```

```http
POST /v1/vietqr/laundry/webhook/:hotelId?secret=<webhookSecret>
```

Endpoint cũ vẫn được giữ tương thích và delegate về cùng handler:

```http
POST /v1/restaurant/vietqr/webhook/:hotelId?secret=<webhookSecret>
```

```http
POST /v1/laundry/vietqr/webhook/:hotelId?secret=<webhookSecret>
```

## Production webhook URL và nhiều khách sạn

Nguyên tắc production là dùng chung code xử lý webhook trong backend, nhưng không dùng chung một URL webhook duy nhất cho mọi khách sạn.

Mỗi khách sạn và mỗi nghiệp vụ nên có webhook URL riêng:

```http
POST https://api.example.com/v1/vietqr/restaurant/webhook/:hotelId?secret=<webhookSecret>
```

```http
POST https://api.example.com/v1/vietqr/laundry/webhook/:hotelId?secret=<webhookSecret>
```

Ví dụ:

```http
POST https://api.example.com/v1/vietqr/restaurant/webhook/la-passion-premium-cau-go-hotel?secret=...
```

```http
POST https://api.example.com/v1/vietqr/laundry/webhook/la-passion-hcm?secret=...
```

Lý do không nên dùng chung một URL cho tất cả khách sạn:

- Mỗi khách sạn có thể dùng tài khoản ngân hàng nhận tiền khác nhau.
- Mỗi nghiệp vụ có thể dùng `descriptionPrefix` khác nhau như `FOOD`, `LAUNDRY`, sau này có thể thêm `SPA`, `TOUR`, `TRANSPORT`.
- Mã bill/order có thể trùng giữa các khách sạn nếu không kèm ngữ cảnh khách sạn.
- `webhookSecret` nên tách theo khách sạn/nghiệp vụ để giảm rủi ro khi một secret bị lộ.
- Có thể bật/tắt VietQR riêng cho từng khách sạn và từng nghiệp vụ.

Admin settings nên hiển thị sẵn production webhook URL theo `PUBLIC_API_BASE_URL`, `hotelId` và nghiệp vụ để người cấu hình chỉ cần copy sang Casso/SePay/API ngân hàng.

Payload generic tối thiểu:

```json
{
  "amount": 70000,
  "reference": "DS-ABC123",
  "transactionId": "BANK_TXN_001",
  "content": "FOOD DS-ABC123"
}
```

Với laundry, content thường là:

```json
{
  "amount": 70000,
  "reference": "LD-ABC123",
  "transactionId": "BANK_TXN_002",
  "content": "LAUNDRY LD-ABC123"
}
```

Backend sẽ:

1. Kiểm tra khách sạn có bật VietQR.
2. Kiểm tra secret nếu khách sạn có cấu hình `webhookSecret`.
3. Parse payload theo `provider`: `generic`, `casso`, hoặc `sepay`.
4. Trích mã bill từ `content`, `reference` hoặc `description`.
5. Tìm `payment_transactions.pending` theo mã bill hoặc transaction id.
6. Nếu chưa có transaction nhưng tìm được bill, backend tạo transaction từ bill để vẫn kiểm tra số tiền.
7. Nếu số tiền khớp, ghi nhận payment method `qr` và đồng bộ trạng thái thanh toán.
8. Nếu số tiền lệch, ghi trạng thái `amount_mismatch` để admin xác nhận tay.
9. Chống ghi trùng payment bằng `reference`/`transactionId`.
10. Ghi log webhook vào `vietqr_webhook_logs` với trạng thái `matched`, `duplicate`, `amount_mismatch`, `unmatched` hoặc `error`.

## Batch reconcile định kỳ

Vì VietQR ngân hàng thường không có webhook tức thời, có thể dùng một job ngoài hệ thống để đọc lịch sử giao dịch từ API ngân hàng/Casso/SePay rồi bắn batch vào backend:

Endpoint canonical:

```http
POST /v1/vietqr/restaurant/reconcile/:hotelId?secret=<webhookSecret>
```

```http
POST /v1/vietqr/laundry/reconcile/:hotelId?secret=<webhookSecret>
```

Endpoint cũ vẫn được giữ tương thích:

```http
POST /v1/restaurant/vietqr/reconcile/:hotelId?secret=<webhookSecret>
```

```http
POST /v1/laundry/vietqr/reconcile/:hotelId?secret=<webhookSecret>
```

Payload:

```json
{
  "transactions": [
    {
      "amount": 70000,
      "content": "FOOD DS-ABC123",
      "transactionId": "BANK_TXN_001"
    }
  ]
}
```

Luồng này dùng chung logic với webhook:

- Match theo mã bill trong nội dung chuyển khoản.
- So số tiền với `payment_transactions.expectedAmount`.
- Đúng tiền thì tự ghi nhận payment.
- Lệch tiền thì chuyển `payment_transactions.status=amount_mismatch`.
- Không match bill thì log `unmatched`.

Nếu chưa nạp API ngân hàng/Casso/SePay, bỏ qua batch reconcile và dùng manual payment trong admin.

## Admin đối soát

Trong admin `/restaurant` tab `Bills` và admin `/laundry` tab `Bills` có khối giao dịch VietQR/đối soát:

- `pending`: đã tạo QR, đang chờ đối soát.
- `amount_mismatch`: đã nhận được giao dịch nhưng số tiền thiếu/thừa so với bill.
- Nút `Xác nhận tay`: dùng khi nhân viên kiểm tra sao kê thực tế và chấp nhận giao dịch lệch/ngoại lệ.

Khi xác nhận tay, backend:

1. Đổi transaction sang `manual_confirmed`.
2. Ghi nhận thanh toán method `qr` cho nghiệp vụ tương ứng.
3. Đồng bộ trạng thái thanh toán order/bill liên quan.

## Casso / Sepay

- `casso`: backend ưu tiên đọc dữ liệu trong `payload.data`, hỗ trợ các trường phổ biến như `amount`, `creditAmount`, `description`, `tid`.
- `sepay`: backend hỗ trợ các trường phổ biến như `transferAmount`, `content`, `referenceCode`, `transactionId`.
- Nếu provider gửi format khác, có thể tạm chọn `generic` và map qua các trường `amount`, `content`, `reference`, `transactionId`.

## Log và đối soát

- `matched`: webhook match đúng bill và tạo thanh toán thành công.
- `duplicate`: webhook đã xử lý trước đó, không tạo thêm payment.
- `amount_mismatch`: tìm được bill nhưng số tiền chuyển khoản không khớp số cần thu.
- `unmatched`: không tìm thấy bill từ nội dung chuyển khoản.
- `error`: payload lỗi, số tiền không hợp lệ hoặc bill không cho ghi nhận thanh toán.

Log raw payload giúp đối soát khi khách chuyển khoản sai nội dung, provider bắn webhook trùng, hoặc cấu hình provider chưa đúng.
