import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type LaundryOrderStatus = 'submitted' | 'accepted' | 'processing' | 'ready' | 'delivered' | 'completed' | 'cancelled';
export type LaundryServiceType = 'wash' | 'dry_clean' | 'iron' | 'wash_iron' | 'express';
export type LaundryPaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'voided';
export type LaundryPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'qr' | 'room_charge' | 'other';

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

  @Column({ default: false })
  expressAvailable: boolean;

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

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  total: string;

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
