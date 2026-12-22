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
      "webhookSecret": "secret-tu-chon",
      "toleranceAmount": 1000
    },
    "billing": {
      "serviceChargePercent": 5,
      "vatPercent": 8,
      "pricesIncludeVat": false,
      "vatOnServiceCharge": true,
      "roundingUnit": 1000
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
- `bankCode`: nên nhập **BIN 6 số** của ngân hàng (ví dụ `970436`). Mã ngắn (`VCB`, `BIDV`, `TCB`, `MB`, `ACB`...) vẫn dùng được cho ảnh `img.vietqr.io` và một số ngân hàng phổ biến; ngân hàng không có trong danh sách thì API không trả `qrPayload`.
- `accountNo`: số tài khoản nhận tiền.
- `accountName`: tên chủ tài khoản hiển thị trên QR.
- `template`: template ảnh QR của `img.vietqr.io`, mặc định `compact2`.
- `descriptionPrefix`: tiền tố nội dung chuyển khoản, mặc định `FOOD` cho restaurant và `LAUNDRY` cho laundry. Chỉ giữ chữ và số (ký tự khác bị bỏ).
- `toleranceAmount` (Q28): mức lệch chấp nhận, mặc định 0. Lệch trong ngưỡng thì giao dịch là `within_tolerance`; nếu thiếu, phần thiếu được ghi một dòng điều chỉnh để bill thành đã trả. Vẫn đưa vào danh sách cần tra soát.
- `restaurant.billing` (Q29): phí phục vụ và VAT, xem [food-order-module.md](food-order-module.md) mục "Phí phục vụ và VAT".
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

`status` của từng giao dịch: `matched`, `within_tolerance`, `partial`, `overpaid`, `unmatched`, `duplicate`, `ignored` (giao dịch tiền ra), `error`. HTTP 200 khi đã xử lý, kể cả khi giao dịch không khớp, để provider không gửi lại.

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

## Ghi tiền và tra soát (Q28, cập nhật đợt 2)

Tiền về luôn được ghi vào bill **đúng số thực nhận**. Số cần thu là số còn phải trả của bill tại lúc tiền về (đọc trong transaction có khoá bill).

| Trạng thái | Khi nào | Bill | Cần tra soát |
|---|---|---|---|
| `matched` | Đúng số còn phải trả | Ghi khoản thu | Không |
| `within_tolerance` | Lệch ≤ `toleranceAmount` | Ghi khoản thu; nếu thiếu thì ghi thêm dòng `adjustment` cho phần thiếu | Có |
| `partial` | Thiếu nhiều hơn ngưỡng | Ghi khoản thu, bill `partially_paid` | Có |
| `overpaid` | Thừa nhiều hơn ngưỡng, hoặc bill đã trả đủ | Ghi khoản thu, bill hiện tiền thừa | Có |
| `unmatched` | Không có mã bill trong nội dung, hoặc mã không tồn tại | Không ghi; lưu giao dịch `targetType = unassigned` | Có |

Mỗi giao dịch lưu: số cần thu, số nhận, chênh lệch, nội dung chuyển khoản, raw payload (`metadata.raw`), lý do tra soát (`reviewReason`: `WITHIN_TOLERANCE`, `PARTIAL`, `OVERPAID`, `REFERENCE_NOT_FOUND`, `DINING_SESSION_NOT_FOUND`).

Thông báo (A13) cho bộ phận `restaurant` theo luật thông báo của khách sạn:
- `dining_payment.received` (ưu tiên thường): tiền vào đúng số.
- `dining_payment.needs_review` (ưu tiên cao): mọi trạng thái khác `matched`.
- `dining_payment.refunded`: khi staff hoàn tiền.

Laundry dùng cùng cách phân loại, nhưng không ghi tiền tự động khi thiếu/thừa: order chỉ chuyển `paid` khi `matched` hoặc `within_tolerance`. Giao dịch `partial`/`overpaid` của laundry dùng nút xác nhận tay như trước.

## Admin đối soát

Admin `/restaurant` tab `Bills`, khối "Giao dịch QR cần tra soát":

- Giao dịch `pending` (đã tạo QR, chưa thấy tiền về): nút **Xác nhận tay**, dùng khi nhân viên đã thấy tiền trong tài khoản mà webhook chưa tới. Chỉ chạy một lần; ghi khoản thu `qr` với `reference` là mã giao dịch ngân hàng hoặc `manual:<id>`.
- Giao dịch cần tra soát: nút **Đánh dấu đã tra soát**, chọn cách xử lý `accepted` (chấp nhận), `refunded_outside` (đã hoàn ngoài hệ thống), `kept_as_tip` (giữ làm tip), `other`. Trừ `accepted`, phải có ghi chú. Lưu người xử lý, thời điểm, cách xử lý.
- Giao dịch `unmatched`: có thể **gán vào bill** (nhập mã bill). Backend ghi khoản thu vào bill đó (mã giao dịch ngân hàng là reference unique nên không ghi trùng) rồi đánh dấu `assigned`.
- Bill thừa tiền: dùng **Hoàn tiền** trong chi tiết bill (xem dưới).

API:

```http
GET  /v1/admin/hotels/:slug/restaurant/payment-transactions?needsReview=true
POST /v1/admin/hotels/:slug/restaurant/payment-transactions/:id/confirm   { "note": "..." }
POST /v1/admin/hotels/:slug/restaurant/payment-transactions/:id/resolve   { "resolution": "kept_as_tip", "note": "..." }
POST /v1/admin/hotels/:slug/restaurant/payment-transactions/:id/resolve   { "resolution": "assigned", "diningSessionId": "<uuid>", "note": "..." }
POST /v1/admin/hotels/:slug/restaurant/dining-sessions/:id/refunds        { "amount": 20000, "method": "cash", "reason": "..." }
POST /v1/admin/hotels/:slug/restaurant/dining-sessions/:id/refunds        { "voidPaymentId": "<uuid>", "reason": "nhập nhầm" }
```

`/confirm` của bill nhà hàng chỉ nhận giao dịch `pending` (và `amount_mismatch` của dữ liệu cũ); trạng thái khác trả `PAYMENT_TRANSACTION_USE_RESOLVE`.

## QR tự sinh (A10)

`GET /v1/restaurant/dining-sessions/:id/vietqr` trả thêm `qrPayload`: chuỗi VietQR theo chuẩn EMVCo/NAPAS (BIN, số tài khoản, số tiền, nội dung, CRC16). App food-order tự vẽ QR từ chuỗi này bằng thư viện `qrcode` (cùng thư viện admin dùng), không gửi dữ liệu sang `img.vietqr.io`. Không có `qrPayload` (ngân hàng không xác định được BIN) thì app dùng ảnh `qrImageUrl` như trước. **Trước go-live phải quét thử bằng app ngân hàng thật** cho từng khách sạn.

Endpoint này không ghi DB khi số tiền và nội dung không đổi (A12). App food-order chỉ gọi lại khi số còn phải trả của bill thay đổi.

## Casso / Sepay

- `sepay` (ưu tiên, Q27): đọc `id`, `transferType`, `transferAmount`, `content`, `referenceCode`, `transactionDate`. Chỉ nhận `transferType = "in"`.
- `casso`: đọc mọi phần tử `data[]`: `tid`, `amount` (âm = tiền ra), `description`, `when`.
- `generic`: `amount`, `content`/`description`, `transactionId`, `transactionDate`.

## Log và đối soát

- `matched`: webhook match đúng bill và tạo thanh toán thành công.
- `duplicate`: webhook đã xử lý trước đó, không tạo thêm payment.
- `ignored`: giao dịch tiền ra, bỏ qua.
- `within_tolerance`, `partial`, `overpaid`: tìm được bill, đã ghi tiền, cần tra soát (xem bảng ở trên).
- `amount_mismatch`: trạng thái của đợt 1, chỉ còn ở dữ liệu cũ.
- `unmatched`: không tìm thấy bill từ nội dung chuyển khoản.
- `error`: payload lỗi, số tiền không hợp lệ hoặc bill không cho ghi nhận thanh toán.

Log raw payload giúp đối soát khi khách chuyển khoản sai nội dung, provider bắn webhook trùng, hoặc cấu hình provider chưa đúng.

## Hạn chế đã biết (cập nhật 2026-12-18 sau đợt sửa 2)

Chi tiết và kế hoạch sửa: [restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md), nhóm A.

Đã sửa trong đợt 1: secret bắt buộc và chỉ qua header; nhận đúng payload SePay/Casso; bỏ giao dịch tiền ra; response không trả bill; chống trùng bằng mã giao dịch và unique index; không dùng lại transaction đã matched; xác nhận tay chỉ một lần; mã bill ngẫu nhiên không dấu `-`; nội dung chuyển khoản không chứa tên khách; không sinh QR cho bill khác VND; bỏ route cũ.

Đã sửa trong đợt 2: ghi đúng số tiền thực nhận, phân loại `matched`/`within_tolerance`/`partial`/`overpaid`/`unmatched`, danh sách cần tra soát và gán bill tay, `toleranceAmount`, thông báo tiền vào và cần tra soát, hoàn tiền/huỷ khoản thu, payload VietQR EMVCo và app khách tự vẽ QR, endpoint QR không ghi DB khi không đổi.

Còn lại:
- `webhookSecret` và thông tin tài khoản vẫn nằm trong `hotel.settings` (chuyển sang kho secret ở đợt bảo mật chung).
- Chưa hỗ trợ chữ ký HMAC của Casso webhook v2.
- Laundry chưa có màn tra soát riêng; giao dịch thiếu/thừa của laundry vẫn xử lý bằng xác nhận tay.
- `vietqr_webhook_logs` lưu raw payload vô thời hạn.
- Mã order laundry vẫn sinh theo thời gian.
