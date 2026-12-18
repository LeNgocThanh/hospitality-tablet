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
- `descriptionPrefix`: tiền tố nội dung chuyển khoản, mặc định `FOOD` cho restaurant và `LAUNDRY` cho laundry. Chỉ giữ chữ và số (ký tự khác bị bỏ).
- `webhookSecret`: secret xác thực webhook, **bắt buộc**. Chưa có secret thì webhook trả `400 VIETQR_WEBHOOK_NOT_CONFIGURED`. Chỉ nhận qua header (xem mục "Xác thực webhook"), không nhận `?secret=` trên URL.

## Guest API

```http
GET /v1/restaurant/dining-sessions/:id/vietqr
Authorization: Bearer <miniAppToken>   (hoặc X-API-Key)
X-Guest-Token: <guestAccessToken trả về lúc tạo order>
```

Khách chỉ lấy được QR của bill mình: có `X-Guest-Token` đúng bill, hoặc dùng key gắn cố định với phòng/bàn và bill do chính key đó tạo. Bill đã trả đủ thì trả `{ "enabled": false, "paid": true }`. Bill khác VND thì trả `{ "enabled": false, "reason": "VIETQR_VND_ONLY" }`.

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
  "reference": "DS7K3QX9AB",
  "transactionId": "uuid-payment-transaction",
  "transactionStatus": "pending",
  "transferContent": "FOOD DS7K3QX9AB",
  "qrImageUrl": "https://img.vietqr.io/image/..."
}
```

Mã bill nhà hàng là `DS` + 8 ký tự ngẫu nhiên (chữ in hoa và số, không có `I`, `L`, `O`, `U`, không có dấu `-`), unique theo khách sạn. Nội dung chuyển khoản chỉ gồm tiền tố và mã, **không chứa tên khách, số phòng hay số bàn**. Khi đối soát, backend tìm mã kể cả khi app ngân hàng bỏ khoảng trắng, bỏ dấu `-` hoặc đổi chữ thường; không tìm thấy mã thì coi là `unmatched` (không lấy cả nội dung làm mã).

Với laundry, `reference` vẫn là mã order dạng `LD-...` (sinh theo thời gian, sẽ đổi ở đợt review laundry) và `transferContent` dạng `LAUNDRY LDXXXX`.

## Webhook xác nhận thanh toán

Endpoint canonical dùng chung handler:

```http
POST /v1/vietqr/restaurant/webhook/:hotelId
```

```http
POST /v1/vietqr/laundry/webhook/:hotelId
```

Route cũ `/v1/restaurant/vietqr/*` và `/v1/laundry/vietqr/*` **đã bỏ** (trả 404).

### Xác thực webhook

Secret bắt buộc, chỉ nhận qua một trong các header sau, so sánh constant-time:

| Provider | Header |
|---|---|
| SePay | `Authorization: Apikey <webhookSecret>` (trên SePay chọn kiểu xác thực **API Key** và dán `webhookSecret`) |
| Casso (webhook v1) | `secure-token: <webhookSecret>` |
| Generic / script đối soát | `x-vietqr-secret: <webhookSecret>` hoặc `Authorization: Bearer <webhookSecret>` |

Chữ ký HMAC của Casso webhook v2 chưa hỗ trợ (Q27 chọn SePay trước).

Body được nhận nguyên dạng, không qua DTO whitelist, nên các field riêng của provider (`transferAmount`, `transferType`, `data[]`, `id`...) đọc được đầy đủ.

### Response

Webhook chỉ trả trạng thái, không trả bill/order:

```json
{ "ok": true, "success": true, "total": 1, "results": [{ "status": "matched" }] }
```

`status` của từng giao dịch: `matched`, `amount_mismatch`, `unmatched`, `duplicate`, `ignored` (giao dịch tiền ra), `error`. HTTP 200 khi đã xử lý, kể cả khi giao dịch không khớp, để provider không gửi lại.

## Production webhook URL và nhiều khách sạn

Nguyên tắc production là dùng chung code xử lý webhook trong backend, nhưng không dùng chung một URL webhook duy nhất cho mọi khách sạn.

Mỗi khách sạn và mỗi nghiệp vụ nên có webhook URL riêng:

```http
POST https://api.example.com/v1/vietqr/restaurant/webhook/:hotelId
```

```http
POST https://api.example.com/v1/vietqr/laundry/webhook/:hotelId
```

Ví dụ:

```http
POST https://api.example.com/v1/vietqr/restaurant/webhook/la-passion-premium-cau-go-hotel
```

```http
POST https://api.example.com/v1/vietqr/laundry/webhook/la-passion-hcm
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
  "transactionId": "BANK_TXN_001",
  "content": "FOOD DS7K3QX9AB",
  "transactionDate": "2026-12-18 10:00:00"
}
```

Với laundry, content thường là:

```json
{
  "amount": 70000,
  "transactionId": "BANK_TXN_002",
  "content": "LAUNDRY LD-ABC123"
}
```

Backend sẽ, với từng giao dịch trong request:

1. Kiểm tra khách sạn có bật VietQR, đã cấu hình `webhookSecret`, và header đúng secret.
2. Parse payload theo `provider`: `generic`, `casso` (mọi phần tử `data[]`), hoặc `sepay`.
3. Bỏ qua giao dịch tiền ra (SePay `transferType = "out"`, Casso số tiền âm) → `ignored`.
4. Tạo khoá chống trùng từ mã giao dịch của provider (`sepay:<id>`, `casso:<tid>`...). Provider không gửi mã thì băm số tiền + nội dung + thời gian giao dịch. Khoá đã xử lý trước đó → `duplicate`.
5. Trích mã bill/order từ nội dung chuyển khoản. Không thấy → `unmatched`.
6. Lấy `payment_transactions` đang `pending` của bill; chưa có thì tạo mới với số tiền còn phải trả. **Không dùng lại transaction đã `matched`.**
7. Số tiền khớp → `matched`, ghi `dining_payment` method `qr` với `reference` = khoá chống trùng, trong một transaction DB có khoá dòng bill. Lệch → `amount_mismatch`, chưa ghi payment, chờ xác nhận tay.
8. Unique index `(hotelId, providerTransactionId)` trên `payment_transactions` và `(hotelId, method, reference)` cho payment QR chặn ghi trùng khi hai request đến cùng lúc.
9. Ghi log vào `vietqr_webhook_logs`.

## Batch reconcile định kỳ

Vì VietQR ngân hàng thường không có webhook tức thời, có thể dùng một job ngoài hệ thống để đọc lịch sử giao dịch từ API ngân hàng/Casso/SePay rồi bắn batch vào backend:

Endpoint canonical:

```http
POST /v1/vietqr/restaurant/reconcile/:hotelId
x-vietqr-secret: <webhookSecret>
```

```http
POST /v1/vietqr/laundry/reconcile/:hotelId
x-vietqr-secret: <webhookSecret>
```

Payload (tối đa 500 dòng; mỗi dòng theo định dạng của provider đã cấu hình):

```json
{
  "transactions": [
    {
      "amount": 70000,
      "content": "FOOD DS7K3QX9AB",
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

1. Đổi transaction sang `manual_confirmed`. Chỉ đổi được từ `pending` hoặc `amount_mismatch`, và chỉ một lần (bấm lần hai trả `PAYMENT_TRANSACTION_ALREADY_CONFIRMED`).
2. Ghi nhận thanh toán method `qr` cho nghiệp vụ tương ứng, `reference` là mã giao dịch ngân hàng (hoặc `manual:<id transaction>`), nên không trùng với payment do webhook đã ghi.
3. Đồng bộ trạng thái thanh toán order/bill liên quan.

## Casso / Sepay

- `sepay` (ưu tiên, Q27): đọc `id`, `transferType`, `transferAmount`, `content`, `referenceCode`, `transactionDate`. Chỉ nhận `transferType = "in"`.
- `casso`: đọc mọi phần tử `data[]`: `tid`, `amount` (âm = tiền ra), `description`, `when`.
- `generic`: `amount`, `content`/`description`, `transactionId`, `transactionDate`.

## Log và đối soát

- `matched`: webhook match đúng bill và tạo thanh toán thành công.
- `duplicate`: webhook đã xử lý trước đó, không tạo thêm payment.
- `ignored`: giao dịch tiền ra, bỏ qua.
- `amount_mismatch`: tìm được bill nhưng số tiền chuyển khoản không khớp số cần thu.
- `unmatched`: không tìm thấy bill từ nội dung chuyển khoản.
- `error`: payload lỗi, số tiền không hợp lệ hoặc bill không cho ghi nhận thanh toán.

Log raw payload giúp đối soát khi khách chuyển khoản sai nội dung, provider bắn webhook trùng, hoặc cấu hình provider chưa đúng.

## Hạn chế đã biết (cập nhật 2026-12-18 sau đợt sửa 1)

Chi tiết và kế hoạch sửa: [restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md), nhóm A.

Đã sửa trong đợt 1: secret bắt buộc và chỉ qua header; nhận đúng payload SePay/Casso; bỏ giao dịch tiền ra; response không trả bill; chống trùng bằng mã giao dịch và unique index; không dùng lại transaction đã matched; xác nhận tay chỉ một lần; mã bill ngẫu nhiên không dấu `-`; nội dung chuyển khoản không chứa tên khách; không sinh QR cho bill khác VND; bỏ route cũ.

Còn lại:
- `webhookSecret` và thông tin tài khoản vẫn nằm trong `hotel.settings` (chuyển sang kho secret ở đợt bảo mật chung).
- Chưa hỗ trợ chữ ký HMAC của Casso webhook v2.
- Lệch tiền (`amount_mismatch`) chưa ghi vào bill và chưa có cảnh báo cho thu ngân; tolerance luôn bằng 0. Sẽ làm theo Q28 ở đợt 2.
- Ảnh QR vẫn lấy từ `img.vietqr.io`; app food-order poll 10 giây/lần và mỗi lần đều ghi lại `payment_transactions` (đợt 2).
- `vietqr_webhook_logs` lưu raw payload vô thời hạn.
- Mã order laundry vẫn sinh theo thời gian.
