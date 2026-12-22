import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * - `pending`: đang chờ tiền về.
 * - `matched`: đúng số tiền.
 * - `within_tolerance`: lệch trong ngưỡng `vietqr.toleranceAmount`.
 * - `partial`: chuyển thiếu; `overpaid`: chuyển thừa.
 * - `unmatched`: có tiền về nhưng không tìm thấy bill/order theo nội dung.
 * - `amount_mismatch`: trạng thái cũ (đợt 1), chỉ còn ở dữ liệu cũ.
 */
export type PaymentTransactionStatus =
  | 'pending'
  | 'matched'
  | 'within_tolerance'
  | 'partial'
  | 'overpaid'
  | 'unmatched'
  | 'amount_mismatch'
  | 'manual_confirmed'
  | 'cancelled'
  | 'expired';
/** Cách staff xử lý một giao dịch cần tra soát. */
export type PaymentReviewResolution = 'accepted' | 'refunded_outside' | 'kept_as_tip' | 'assigned' | 'other';
export type PaymentTransactionSource = 'vietqr' | 'bank_api' | 'casso' | 'sepay' | 'manual';
export type PaymentTransactionTargetType = 'dining_session' | 'service_submission' | 'laundry_order' | 'unassigned';

// Một giao dịch ngân hàng (mã của provider) chỉ được gắn vào một transaction trong mỗi khách sạn.
@Index('uq_payment_txn_provider_txn', ['hotelId', 'providerTransactionId'], { unique: true, where: '"providerTransactionId" IS NOT NULL' })
@Entity('payment_transactions')
export class PaymentTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  targetType: PaymentTransactionTargetType;

  @Index()
  @Column()
  targetId: string;

  @Index()
  @Column()
  reference: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  expectedAmount: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  receivedAmount?: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  status: PaymentTransactionStatus;

  @Column({ type: 'varchar', default: 'vietqr' })
  source: PaymentTransactionSource;

  @Index()
  @Column({ nullable: true })
  providerTransactionId?: string;

  @Column({ nullable: true })
  transferContent?: string;

  @Column({ nullable: true })
  matchedAt?: Date;

  @Column({ nullable: true })
  confirmedAt?: Date;

  @Column({ nullable: true })
  confirmedBy?: string;

  @Column({ type: 'text', nullable: true })
  note?: string;

  /** Có tiền về nhưng không khớp hoàn toàn (thiếu, thừa, lệch nhỏ, không tìm thấy bill): cần staff tra soát. */
  @Index()
  @Column({ type: 'boolean', default: false })
  needsReview: boolean;

  /** Lý do cần tra soát, ví dụ `PARTIAL`, `OVERPAID`, `WITHIN_TOLERANCE`, `REFERENCE_NOT_FOUND`. */
  @Column({ type: 'varchar', nullable: true })
  reviewReason?: string;

  @Column({ type: 'varchar', nullable: true })
  reviewResolution?: PaymentReviewResolution;

  @Column({ nullable: true })
  reviewedAt?: Date;

  @Column({ nullable: true })
  reviewedBy?: string;

  @Column({ type: 'text', nullable: true })
  reviewNote?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
