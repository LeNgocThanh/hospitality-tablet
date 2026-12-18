# Live APIs – Kết quả review code và kế hoạch sửa và nâng cấp

Trạng thái: **đã review, chưa code**. Phạm vi gồm:
- entity `live_api_rules`;
- `HotelService.listLiveApis`/`replaceLiveApis`;
- endpoint `GET/PUT /v1/admin/hotels/:slug/live-apis`;
- trang admin `/live-apis`;
- phần chạy rule trong orchestrator (`_runLiveRules`, weather, FX, time/date).

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Các lỗi đã ghi ở [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md) (A2 regex tiếng Việt, A5 thời tiết tiếng Anh lẫn tiếng Việt, A6 trả `noDataMessage` quá sớm, A7 tách số tiền FX, A8 lỗi mạng gây 500) không lặp lại ở đây, nhưng sẽ được sửa cùng đợt.

## A. Lỗi trong cấu hình và cách chạy rule

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | Trường `config` (jsonb) và `fallbackTo` được lưu nhưng **orchestrator không bao giờ đọc**. Admin nhập lat/lng, đơn vị hay tham số trong `config` đều vô tác dụng. Rule `kind = 'custom'` được lưu nhưng không có code nào chạy. | entity, `_runLiveRule` | Cao |
| A2 | ✅ Hỏi "thời tiết **ngày kia**" lại trả thời tiết **ngày mai**: code dùng chung `weather_tomorrow`, luôn lấy phần tử `[1]` của forecast, và câu trả lời ghi "ngày mai". | orchestrator `_handleWeatherQuery`, `_fetchOpenMeteoTomorrowWeather` | Cao |
| A3 | Câu trả lời FX hiện "(nguồn: **registry**)" cho khách, vì tên nguồn thật (OpenERAPI/Frankfurter/khách sạn) bị mất và thay bằng chuỗi cố định. | `_handleFxQuery` → `_formatFxReply(..., 'registry')` | Trung bình |
| A4 | `replaceLiveApis` **xóa hết rồi mới tạo lại**, không dùng transaction: lỗi giữa chừng thì khách sạn mất toàn bộ rule. Mỗi lần lưu, id đổi hết nên không theo dõi được lịch sử. | `hotel.service.ts` | Trung bình |
| A5 | Body `{ rules: LiveApiRuleDto[] }` khai báo kiểu inline, nên ValidationPipe **không kiểm tra** từng rule. `kind`/`source`/`provider` là chuỗi tự do, không có enum; sai chính tả thì rule im lặng không chạy. | `admin.controller.ts` | Trung bình |
| A6 | Không có endpoint "chạy thử rule". Admin không biết rule có trả dữ liệu hay không cho tới khi khách hỏi. | controller, trang admin | Trung bình |
| A7 | Toàn bộ logic live API (khoảng 600 dòng) nằm trong `orchestrator.service.ts`, gồm cả phần gọi HTTP, format, map weather code. Không tách thành provider, không test riêng được. | orchestrator | Trung bình |

## B. Nguồn dữ liệu – giấy phép, độ phủ, độ chính xác

| # | Vấn đề | Mức |
|---|---|---|
| B1 | **Open-Meteo (thời tiết)**: điều khoản chính thức ghi bản miễn phí chỉ dành cho **phi thương mại**; dùng thương mại phải mua gói trả phí. Hệ thống khách sạn là sản phẩm thương mại, nên đang dùng sai giấy phép. | Cao |
| B2 | **open.er-api.com (tỷ giá)**: endpoint mở chỉ **cập nhật 1 lần/ngày**, có giới hạn tốc độ và **bắt buộc ghi nguồn** kèm link tới exchangerate-api.com. Hiện tại không ghi nguồn. | Cao |
| B3 | **Sai loại tỷ giá cho bài toán khách sạn**: các API đang dùng trả tỷ giá **trung bình thị trường (mid-market)**. Khách hỏi "đổi 100 USD được bao nhiêu" cần **giá mua** mà quầy lễ tân hoặc ngân hàng thực sự áp dụng. Trả mid-market dễ gây tranh cãi khi khách đổi tiền thật. | Cao |
| B4 | **Frankfurter**: code gọi `api.frankfurter.app/latest` (v1). Dữ liệu ECB không có VND; trang mới `frankfurter.dev` cho thấy đã có VND qua nhà cung cấp khác (API v2), nhưng **chưa kiểm tra** endpoint mới. Với cấu hình hiện tại, provider `frankfurter` gần như không trả được cặp có VND. | Trung bình |
| B5 | Thời tiết thiếu thông tin khách hay hỏi nhất: **xác suất mưa** ("chiều nay có mưa không?"), dự báo theo giờ, chỉ số UV, giờ mặt trời mọc/lặn. Fallback `hotel_config` là một đoạn text cố định nên dễ cũ. | Trung bình |
| B6 | Không cache: mỗi câu hỏi gọi lại geocoding và forecast; hỏi "hôm nay và ngày mai" thì gọi tuần tự 2–4 lần, mỗi lần timeout 5 giây. | Trung bình |

## Phương án nâng cấp nguồn dữ liệu

### Thời tiết

**Đề xuất: giữ Open-Meteo, chuyển sang gói thương mại.**

- Cùng API và dữ liệu, chỉ đổi host sang host cho khách hàng trả phí và thêm `apikey`, nên ít phải sửa code nhất. Cần xác nhận giá trên trang pricing chính thức; các trang bên thứ ba ghi giá không khớp nhau.
- Có cache (mục B6) thì số lần gọi rất thấp: mỗi khách sạn khoảng vài chục lần/ngày, vừa với gói thấp nhất.
- Lấy thêm các trường:
  - `precipitation_probability_max`;
  - hourly `precipitation_probability`/`temperature_2m` cho 12 giờ tới;
  - `uv_index_max`, `sunrise`, `sunset`.
  - Tùy chọn: Air Quality API (AQI), hữu ích cho Hà Nội và TP.HCM.
- Bắt buộc lưu lat/lng cho khách sạn (đã có trong settings) để bỏ bước geocoding.
- Chỉ cần nhà cung cấp khác nếu muốn dự phòng, ví dụ OpenWeatherMap hoặc WeatherAPI.com. Kiến trúc provider ở Giai đoạn 2 cho phép thêm sau mà không sửa orchestrator.

### Tỷ giá

**Đề xuất: chuỗi nguồn theo đúng nhu cầu của khách sạn**, câu trả lời luôn nói rõ **loại tỷ giá và thời điểm**:

1. **Tỷ giá quầy của khách sạn** (`hotel_config`), ưu tiên cao nhất:
   - lễ tân nhập giá mua/bán cho từng ngoại tệ, lưu `updatedAt`;
   - quá X giờ chưa cập nhật thì cảnh báo trên admin và bỏ qua nguồn này.
   - Đây là con số khách thực sự nhận khi đổi tại khách sạn.
2. **Tỷ giá niêm yết của ngân hàng** (giá mua/bán), ví dụ Vietcombank:
   - Có endpoint XML công khai được dùng rộng rãi, nhưng **không có tài liệu chính thức**, và đường dẫn đã từng thay đổi (`pXML.aspx`, `ExrateXML.aspx`).
   - Chỉ dùng sau khi kiểm tra endpoint còn chạy và điều khoản cho phép truy cập tự động.
   - Đặt sau cache, dùng bộ parse chịu lỗi tốt.
3. **Tỷ giá tham khảo mid-market**: open.er-api (có ghi nguồn) hoặc Frankfurter v2 sau khi kiểm tra cặp VND. Câu trả lời phải ghi "tỷ giá tham khảo, không phải giá đổi tại quầy".
4. Không có nguồn nào thì trả `noDataMessage`, không đoán.

### Ngày giờ

Giữ đồng hồ hệ thống theo `timezone` của khách sạn (không cần API ngoài). Chỉ cần sửa format theo locale vi/en (phần còn lại để giai đoạn zh/ja).

### Nguồn mới đáng cân nhắc sau (tính năng mới, ngoài phạm vi đợt sửa này)

- Trạng thái chuyến bay (hỗ trợ đưa đón sân bay, nối với mini-app transport).
- Chỉ số chất lượng không khí (AQI).
- Sự kiện hoặc ngày lễ địa phương.

## Kế hoạch sửa

### Giai đoạn 1 – Sửa lỗi và đúng giấy phép (vi/en)

1. A2: tách `weather_day_after` hoặc tham số `dayOffset` (0/1/2), lấy đúng phần tử forecast, câu trả lời ghi đúng ngày.
2. A3: câu trả lời FX ghi đúng tên nguồn, loại tỷ giá và thời điểm cập nhật.
3. B1: thêm cấu hình `OPEN_METEO_API_KEY`/host thương mại (dùng khi có key) và ghi chú giấy phép vào `deployment-notes.md`.
4. B2: ghi nguồn cho open.er-api trong câu trả lời hoặc UI theo yêu cầu điều khoản; cache theo ngày.
5. B6: cache weather (10–15 phút theo lat/lng), FX (theo tần suất cập nhật của nguồn), geocoding (lâu dài).
6. A5: DTO dạng class có `@ValidateNested`, enum cho `kind`/`source`/`provider`; `config` có schema theo từng provider.
7. A4: `replaceLiveApis` chạy trong transaction; upsert theo id thay vì xóa hết.
8. Cùng đợt: các mục A2, A5, A6, A7, A8 của plan orchestrator.

### Giai đoạn 2 – Tách module `live-facts` theo provider

1. A7: tạo `libs/live-facts`:
   - interface `LiveFactProvider { kind; provider; fetch(context, config) }`;
   - provider `system-clock`, `open-meteo`, `open-er-api`, `frankfurter`, `hotel-config`, `fixed`;
   - một runner chạy chuỗi fallback theo priority. `fallbackTo` được dùng thật, hoặc bỏ hẳn nếu chỉ cần priority.
   - Orchestrator chỉ gọi `liveFacts.answer(intent, context)`.
2. A1: provider đọc `rule.config` (lat/lng, units, base currency, apikey tham chiếu từ secret). Bỏ `kind = 'custom'` khỏi UI cho tới khi có thiết kế rõ (HTTP tùy ý từ admin có rủi ro SSRF, giống webhook của scenario).
3. A6: endpoint `POST /admin/hotels/:slug/live-apis/:id/test` chạy thử rule với câu hỏi mẫu, trả kết quả, nguồn, thời gian và lỗi; nút "Chạy thử" trên trang admin.
4. Unit test cho từng provider (mock HTTP), cho runner (thứ tự fallback, `noDataMessage`) và cho format vi/en.

### Giai đoạn 3 – Nâng cấp dữ liệu

1. B5: thời tiết có xác suất mưa, dự báo theo giờ cho các câu "chiều nay/tối nay", UV, giờ mặt trời mọc/lặn; map weather code vi/en.
2. B3: tỷ giá quầy khách sạn có giá mua/bán và `updatedAt`, kèm màn nhập nhanh cho lễ tân (admin `/live-apis` hoặc settings) và cảnh báo khi quá hạn.
3. Provider tỷ giá ngân hàng: chỉ làm sau khi kiểm tra endpoint và điều khoản; có cache và parse chịu lỗi.
4. B4: kiểm tra Frankfurter v2 với VND; nếu đạt thì đổi endpoint, nếu không thì bỏ provider này khỏi preset.

### Giai đoạn ngôn ngữ sau (zh/ja…)

Format ngày giờ, mô tả thời tiết, câu FX theo zh/ja.

## Câu hỏi cần bạn quyết định

Ba câu dưới đây là Q13–Q15 trong file tổng hợp.

1. Có mua gói thương mại của Open-Meteo không, hay muốn so sánh thêm nhà cung cấp khác?
2. Với tỷ giá: khách sạn có đổi ngoại tệ tại quầy không? Nếu có, tỷ giá quầy nên là nguồn ưu tiên số 1.
3. Có muốn dùng tỷ giá niêm yết của ngân hàng (ví dụ Vietcombank) không, khi biết endpoint này không có tài liệu chính thức?

## Nguồn tham khảo

- Open-Meteo – Terms: https://open-meteo.com/en/terms
- Open-Meteo – Pricing: https://open-meteo.com/en/pricing
- ExchangeRate-API – Open Access: https://www.exchangerate-api.com/docs/free
- Frankfurter – VND: https://frankfurter.dev/currencies/vnd/
- Frankfurter – ECB provider: https://frankfurter.dev/providers/ecb/
- Vietcombank exchange rate (bên thứ ba): https://allratestoday.com/blog/vietcombank-exchange-rate-api/

## Liên quan

- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): A2, A5–A8 (regex, thời tiết song ngữ, fallback, FX, lỗi mạng).
- [scenario-review-plan.md](scenario-review-plan.md): `kind = 'custom'` có rủi ro SSRF giống `webhook_call`.
- Doc tính năng: `live-apis.md` (đã thêm "Hạn chế đã biết").
