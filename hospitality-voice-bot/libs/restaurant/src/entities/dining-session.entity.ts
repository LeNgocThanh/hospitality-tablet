import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type DiningSessionStatus = 'open' | 'payment_pending' | 'paid' | 'completed' | 'cancelled';
export type DiningPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'refunded' | 'voided';
export type DiningPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'room_charge' | 'qr' | 'other';

@Index('uq_dining_session_code', ['hotelId', 'sessionCode'], { unique: true })
@Entity('dining_sessions')
export class DiningSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sessionCode: string;

  @Column({ type: 'varchar', default: 'open' })
  status: DiningSessionStatus;

  @Column({ type: 'varchar', default: 'unpaid' })
  paymentStatus: DiningPaymentStatus;

  @Column({ type: 'varchar', default: 'table' })
  source: 'table' | 'online' | 'tablet' | 'voicebot' | 'staff';

  @Index()
  @Column({ nullable: true })
  tableCode?: string;

  @Column({ nullable: true })
  roomNumber?: string;

  @Column({ nullable: true })
  guestName?: string;

  @Column({ nullable: true })
  guestPhone?: string;

  @Index()
  @Column({ nullable: true })
  sourceApiKeyId?: string;

  @Index()
  @Column({ nullable: true })
  sourceSessionId?: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  subtotal: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  discountTotal: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  total: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  paidTotal: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// Một giao dịch QR (mã giao dịch ngân hàng) chỉ được ghi vào bill một lần.
@Index('uq_dining_payment_qr_reference', ['hotelId', 'method', 'reference'], { unique: true, where: `"method" = 'qr' AND "reference" IS NOT NULL` })
@Entity('dining_payments')
export class DiningPayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  diningSessionId: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  amount: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'varchar', default: 'cash' })
  method: DiningPaymentMethod;

  @Column({ type: 'varchar', nullable: true })
  reference?: string;

  @Column({ type: 'text', nullable: true })
  note?: string;

  @Column({ nullable: true })
  actor?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('dining_session_events')
export class DiningSessionEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  diningSessionId: string;

  @Column()
  event: string;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @Column({ nullable: true })
  actor?: string;

  @CreateDateColumn()
  createdAt: Date;
}
