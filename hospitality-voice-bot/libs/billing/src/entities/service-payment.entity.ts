import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Dịch vụ có tiền ghi vào sổ chung. Restaurant vẫn dùng `dining_payments` (gộp sau). */
export type ServicePaymentTargetType = 'laundry_order' | 'transport_request';

/**
 * Loại dòng sổ (số tiền có dấu, xem `summarizeLedger`):
 * - `payment`: tiền thu (+);
 * - `refund`: hoàn tiền / huỷ khoản thu nhập nhầm (−, bắt buộc lý do);
 * - `adjustment`: điều chỉnh giảm số phải trả, không phải tiền thật (+), ví dụ bỏ phần thiếu nhỏ;
 * - `room_charge`: ghi vào phòng, thu lúc checkout (+);
 * - `room_settlement`: lễ tân đã thu khoản ghi phòng (+, phương thức là cách khách trả thật);
 * - `room_charge_void`: huỷ khoản ghi phòng (−, bắt buộc lý do);
 * - `compensation`: tiền bồi thường trả cho khách (−). Không tính vào số đã thu/phải trả của đơn (chi phí riêng).
 */
export type ServicePaymentKind = 'payment' | 'refund' | 'adjustment' | 'room_charge' | 'room_settlement' | 'room_charge_void' | 'compensation';
export const SERVICE_PAYMENT_KINDS: ServicePaymentKind[] = ['payment', 'refund', 'adjustment', 'room_charge', 'room_settlement', 'room_charge_void', 'compensation'];

export type ServicePaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'qr' | 'room' | 'other';
/** Phương thức staff chọn khi thu tiền thật (không gồm `room`). */
export const SERVICE_MONEY_METHODS: ServicePaymentMethod[] = ['cash', 'bank_transfer', 'card', 'qr', 'other'];

/**
 * Sổ giao dịch dịch vụ dùng chung (đợt 2b). Chỉ thêm dòng, không sửa/xoá: sai thì ghi dòng âm.
 * Một giao dịch QR (mã ngân hàng) chỉ được ghi một lần trong mỗi khách sạn.
 */
@Index('uq_service_payment_qr_reference', ['hotelId', 'method', 'reference'], { unique: true, where: `"method" = 'qr' AND "reference" IS NOT NULL` })
@Index('idx_service_payment_target', ['hotelId', 'targetType', 'targetId'])
@Index('idx_service_payment_room', ['hotelId', 'roomNumber'])
@Entity('service_payments')
export class ServicePayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  hotelId: string;

  @Column({ type: 'varchar' })
  targetType: ServicePaymentTargetType;

  @Column()
  targetId: string;

  /** Mã đơn để hiển thị (ví dụ `LD7K2M9QXA`). */
  @Column({ nullable: true })
  targetCode?: string;

  @Column({ nullable: true })
  roomNumber?: string;

  @Column({ type: 'varchar' })
  kind: ServicePaymentKind;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  amount: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'varchar', default: 'cash' })
  method: ServicePaymentMethod;

  @Column({ type: 'varchar', nullable: true })
  reference?: string;

  @Column({ type: 'text', nullable: true })
  note?: string;

  @Column({ nullable: true })
  actor?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @Index()
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
