# Shared UI package

## Mục tiêu

`@hospitality/ui` là package component dùng chung cho các frontend trong monorepo.

Giai đoạn hiện tại dùng kiểu import source trực tiếp, chưa build ra `dist`.

Package này đi theo hướng **shadcn-style**: component là code nội bộ trong repo, dùng Tailwind utility class, dễ chỉnh theme và không phụ thuộc runtime UI framework nặng.

## Cấu trúc

```txt
packages/ui/
├─ package.json
└─ src/
   ├─ badge.tsx
   ├─ button.tsx
   ├─ card.tsx
   ├─ form.tsx
   ├─ sheet.tsx
   ├─ utils.ts
   └─ index.ts
```

Root workspace:

```yaml
packages:
  - "packages/*"
  - "hospitality-laundry"
  - "hospitality-food-order"
  - "hospitality-staff"
```

Frontend con import như sau:

```tsx
import { Button, Card, Sheet } from '@hospitality/ui';
```

## Cách chạy

Chạy `pnpm install` ở root để pnpm link workspace dependency.

Sau đó vẫn có thể chạy app con:

```bash
cd hospitality-laundry
pnpm run dev
```

Hoặc:

```bash
pnpm --dir hospitality-laundry dev
```

## Nguyên tắc

- Không copy component chung vào từng app.
- Không đưa API/business logic vào `@hospitality/ui`.
- Ưu tiên component nhỏ, không kéo dependency nặng nếu chưa cần.
- App iframe như `hospitality-laundry` chỉ dùng primitive cần thiết để giữ bundle gọn.
- Component UI dùng chung đặt ở `packages/ui/src`, app con chỉ import qua `@hospitality/ui`.
- Component mới nên theo phong cách shadcn: API đơn giản, nhận `className`, dùng `cn`, có variant/size khi cần.
- Không import trực tiếp component từ app con khác, ví dụ food-order không import từ laundry.
- Không tạo lại `Button`, `Card`, `Badge`, `Input`, `Sheet` riêng trong từng app nếu `@hospitality/ui` đã có.
- Nếu một component có logic nghiệp vụ, tách làm 2 phần: primitive UI ở `@hospitality/ui`, wrapper nghiệp vụ nằm trong app.
- Khi thêm dependency UI mới như Radix/CVA, phải cân nhắc bundle cho tablet/mini-app iframe trước.

## Quy định shadcn-style

Không bắt buộc dùng CLI shadcn cho mọi app. Quy ước hiện tại:

- `packages/ui` là nơi chứa bản component chuẩn.
- Nếu lấy ý tưởng từ shadcn, copy/chỉnh component vào `packages/ui`, không copy vào từng app.
- Component phải export từ `packages/ui/src/index.ts`.
- Component phải giữ style trung tính theo design token hiện tại: `slate`, `indigo`, `emerald`, `amber`, `red`.
- Tránh hardcode text nghiệp vụ trong component dùng chung.
- Tránh gọi API, đọc localStorage hoặc phụ thuộc router trong component dùng chung.

Ví dụ đúng:

```tsx
import { Button, Card, Input } from '@hospitality/ui';
```

Ví dụ không nên:

```tsx
import { Button } from '../components/Button';
```

trừ khi đó là wrapper rất riêng của app và không trùng primitive đã có.

## Khi tạo frontend mới

1. Thêm app vào `pnpm-workspace.yaml`.
2. Thêm dependency trong `package.json` của app:

```json
"@hospitality/ui": "workspace:*"
```

3. Chạy `pnpm install` ở root.
4. Import component từ `@hospitality/ui`.
5. Nếu thiếu primitive, thêm vào `packages/ui` trước rồi mới dùng trong app.

## Đang áp dụng

`hospitality-laundry`, `hospitality-food-order` và `hospitality-staff` đã dùng:

- `Button`
- `Card`
- `Badge`
- `Sheet`
- `Input`
- `Label`
- `Select`
- `Textarea`
- `cn`
