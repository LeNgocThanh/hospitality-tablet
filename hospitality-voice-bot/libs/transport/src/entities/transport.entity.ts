import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type TransportRequestType = 'airport_pickup' | 'airport_dropoff' | 'point_transfer' | 'hourly_rental' | 'daily_rental' | 'custom';
export type TransportRequestStatus =
  | 'submitted'
  | 'checking'
  | 'quote_pending'
  | 'quoted'
  | 'quote_rejected'
  | 'guest_confirmed'
  | 'partner_confirmed'
  | 'scheduled'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';
export type TransportPaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'voided';
export type TransportPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'qr' | 'room_charge' | 'other';

@Entity('transport_partners')
export class TransportPartner {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  name: string;

  @Column({ nullable: true })
  contactName?: string;

  @Column({ nullable: true })
  phone?: string;

  @Column({ nullable: true })
  zalo?: string;

  @Column({ nullable: true })
  whatsapp?: string;

  @Column({ type: 'jsonb', default: '[]' })
  vehicleTags: string[];

  @Column({ nullable: true })
  note?: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('transport_requests')
export class TransportRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  requestCode: string;

  @Column({ type: 'varchar', default: 'airport_pickup' })
  requestType: TransportRequestType;

  @Column({ type: 'varchar', default: 'submitted' })
  status: TransportRequestStatus;

  @Column({ nullable: true })
  guestName?: string;

  @Column({ nullable: true })
  guestPhone?: string;

  @Column({ nullable: true })
  contactMethod?: string;

  @Column({ nullable: true })
  roomNumber?: string;

  @Column({ nullable: true })
  pickupLocation?: string;

  @Column({ nullable: true })
  dropoffLocation?: string;

  @Column({ nullable: true })
  pickupTime?: string;

  @Column({ nullable: true })
  flightNumber?: string;

  @Column({ nullable: true })
  flightTime?: string;

  @Column({ type: 'int', default: 1 })
  passengerCount: number;

  @Column({ type: 'int', default: 0 })
  luggageCount: number;

  @Column({ nullable: true })
  vehiclePreference?: string;

  @Column({ nullable: true })
  durationText?: string;

  @Column({ nullable: true })
  partnerId?: string;

  @Column({ nullable: true })
  partnerName?: string;

  @Column({ nullable: true })
  driverName?: string;

  @Column({ nullable: true })
  driverPhone?: string;

  @Column({ nullable: true })
  vehiclePlate?: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  partnerPrice?: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  guestPrice?: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'varchar', default: 'unpaid' })
  paymentStatus: TransportPaymentStatus;

  @Column({ type: 'varchar', nullable: true })
  paymentMethod?: TransportPaymentMethod;

  @Column({ nullable: true })
  paymentReference?: string;

  @Column({ nullable: true })
  paidAt?: Date;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'text', nullable: true })
  internalNote?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('transport_request_events')
export class TransportRequestEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  requestId: string;

  @Column()
  fromStatus: string;

  @Column()
  toStatus: string;

  @Column({ nullable: true })
  actor?: string;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
