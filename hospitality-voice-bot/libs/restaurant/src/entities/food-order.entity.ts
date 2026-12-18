import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type FoodOrderSource = 'table' | 'online' | 'tablet' | 'voicebot' | 'staff';
export type FoodOrderStatus = 'draft' | 'submitted' | 'accepted' | 'preparing' | 'ready' | 'served' | 'completed' | 'cancelled';
export type FoodOrderPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'refunded' | 'voided';
export type FoodOrderPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'room_charge' | 'qr' | 'other';

@Index('uq_food_order_code', ['hotelId', 'orderCode'], { unique: true })
@Entity('food_orders')
export class FoodOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  orderCode: string;

  @Column({ type: 'varchar', default: 'table' })
  source: FoodOrderSource;

  @Index()
  @Column({ nullable: true })
  tableId?: string;

  @Column({ nullable: true })
  tableCode?: string;

  @Column({ nullable: true })
  guestName?: string;

  @Column({ nullable: true })
  guestPhone?: string;

  @Column({ nullable: true })
  roomNumber?: string;

  @Index()
  @Column({ nullable: true })
  diningSessionId?: string;

  @Column({ type: 'varchar', default: 'submitted' })
  status: FoodOrderStatus;

  @Column({ type: 'varchar', default: 'unpaid' })
  paymentStatus: FoodOrderPaymentStatus;

  @Column({ type: 'varchar', nullable: true })
  paymentMethod?: FoodOrderPaymentMethod;

  @Column({ type: 'varchar', nullable: true })
  paymentReference?: string;

  @Column({ type: 'text', nullable: true })
  paymentNote?: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  subtotal: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  discountTotal: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  total: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'text', nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('food_order_items')
export class FoodOrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  orderId: string;

  @Index()
  @Column()
  itemId: string;

  @Column({ type: 'jsonb', default: '{}' })
  itemSnapshot: Record<string, any>;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  unitPrice: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  lineTotal: string;

  @Column({ type: 'text', nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '{}' })
  options: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('food_order_status_logs')
export class FoodOrderStatusLog {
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

  @Column({ type: 'text', nullable: true })
  note?: string;

  @CreateDateColumn()
  createdAt: Date;
}
