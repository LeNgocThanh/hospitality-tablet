import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { BillingSnapshot, LedgerPaymentStatus } from '@app/billing';

/**
 * Trạng thái order giặt là, theo thứ tự đi tiến (đợt 2a):
 * mới gửi → đã nhận yêu cầu → đã lấy & kiểm đồ → đang giặt → giặt xong → đã trả đồ → hoàn tất. Huỷ được khi chưa kết thúc.
 */
export type LaundryOrderStatus = 'submitted' | 'accepted' | 'inspected' | 'processing' | 'ready' | 'delivered' | 'completed' | 'cancelled';
export const LAUNDRY_ORDER_STATUS_SEQUENCE: LaundryOrderStatus[] = ['submitted', 'accepted', 'inspected', 'processing', 'ready', 'delivered', 'completed'];
export const LAUNDRY_ORDER_STATUSES: LaundryOrderStatus[] = [...LAUNDRY_ORDER_STATUS_SEQUENCE, 'cancelled'];
export const LAUNDRY_TERMINAL_STATUSES: LaundryOrderStatus[] = ['completed', 'cancelled'];
/**
 * `express` chỉ còn ở dữ liệu cũ: từ đợt 2a giặt nhanh là tuỳ chọn của order (Q33), không còn là loại giặt.
 */
export type LaundryServiceType = 'wash' | 'dry_clean' | 'iron' | 'wash_iron' | 'express';
export const LAUNDRY_ORDERABLE_SERVICE_TYPES: LaundryServiceType[] = ['wash', 'dry_clean', 'iron', 'wash_iron'];
/** Tính từ sổ giao dịch (đợt 2b), xem `summarizeLedger`. */
export type LaundryPaymentStatus = LedgerPaymentStatus;
export const LAUNDRY_PAYMENT_STATUSES: LaundryPaymentStatus[] = ['unpaid', 'partial', 'paid', 'room_charged', 'refund_due', 'refunded', 'voided'];
/** Phương thức của lần thu gần nhất (hiển thị). Chi tiết từng lần thu nằm trong `service_payments`. */
export type LaundryPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'qr' | 'room' | 'room_charge' | 'other';
/** Khách chọn lúc đặt: trả khi nhận đồ hoặc ghi vào phòng (chỉ khi phòng đã xác thực). */
export type LaundryPaymentPreference = 'pay_on_delivery' | 'room_charge';

@Entity('laundry_categories')
export class LaundryCategory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  key: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ default: 100 })
  priority: number;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('laundry_items')
export class LaundryItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sku: string;

  @Index()
  @Column({ nullable: true })
  categoryId?: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ type: 'jsonb', default: '[]' })
  tags: string[];

  @Column({ default: true })
  enabled: boolean;

  @Column({ default: true })
  available: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('laundry_prices')
export class LaundryPrice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  itemId: string;

  @Column({ type: 'varchar', default: 'wash' })
  serviceType: LaundryServiceType;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  price: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  /** Không còn dùng từ đợt 2a (giặt nhanh = phụ phí % cấp order). Giữ cột cho dữ liệu cũ. */
  @Column({ default: false })
  expressAvailable: boolean;

  /** Không còn dùng từ đợt 2a. Giữ cột cho dữ liệu cũ. */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  expressPrice?: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('laundry_orders')
@Index('uq_laundry_order_code', ['hotelId', 'orderCode'], { unique: true })
export class LaundryOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  orderCode: string;

  @Column({ type: 'varchar', default: 'submitted' })
  status: LaundryOrderStatus;

  @Column({ nullable: true })
  guestName?: string;

  @Column({ nullable: true })
  guestPhone?: string;

  @Column({ nullable: true })
  roomNumber?: string;

  @Column({ nullable: true })
  pickupTime?: string;

  @Column({ nullable: true })
  deliveryTime?: string;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  subtotal: string;

  /** Giặt nhanh (Q33): phụ phí % trên giá thường, chụp lúc tạo order. */
  @Column({ default: false })
  express: boolean;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  expressSurcharge: string;

  /** Phí phục vụ/VAT/làm tròn tính bằng bộ tính chung (đợt 2b), chụp lúc tạo order. */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  serviceChargeTotal: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  vatTotal: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  roundingTotal: string;

  @Column({ type: 'jsonb', nullable: true })
  billingSnapshot?: BillingSnapshot | null;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  total: string;

  /** Số tính lại từ sổ sau mỗi lần ghi (đợt 2b): tiền thật đã thu (trừ hoàn). */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  paidTotal: string;

  /** Khoản ghi phòng còn chờ thu lúc checkout. */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  roomChargeOpen: string;

  /** Điều chỉnh giảm số phải trả (bỏ phần thiếu, bồi thường…). */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  adjustmentTotal: string;

  /** Khung giờ lấy đồ khách chọn (Q34). Không chọn thì bắt đầu = lúc đặt. */
  @Column({ type: 'timestamptz', nullable: true })
  pickupWindowStart?: Date;

  @Column({ type: 'timestamptz', nullable: true })
  pickupWindowEnd?: Date;

  /** Hạn trả đồ do backend tính (Q34), dùng cho cảnh báo trễ. */
  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  promisedAt?: Date;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'varchar', default: 'unpaid' })
  paymentStatus: LaundryPaymentStatus;

  @Column({ type: 'varchar', nullable: true })
  paymentMethod?: LaundryPaymentMethod;

  @Column({ nullable: true })
  paymentReference?: string;

  @Column({ nullable: true })
  paidAt?: Date;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('laundry_order_lines')
export class LaundryOrderLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  orderId: string;

  @Column()
  itemId: string;

  @Column()
  priceId: string;

  @Column({ type: 'varchar', default: 'wash' })
  serviceType: LaundryServiceType;

  @Column({ type: 'jsonb', default: '{}' })
  itemSnapshot: Record<string, any>;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  unitPrice: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  lineTotal: string;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('laundry_status_logs')
export class LaundryStatusLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  orderId: string;

  @Column()
  fromStatus: string;

  @Column()
  toStatus: string;

  @Column({ nullable: true })
  actor?: string;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
