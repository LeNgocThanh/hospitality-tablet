import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type PaymentTransactionStatus = 'pending' | 'matched' | 'amount_mismatch' | 'manual_confirmed' | 'cancelled' | 'expired';
export type PaymentTransactionSource = 'vietqr' | 'bank_api' | 'casso' | 'sepay' | 'manual';

@Entity('payment_transactions')
export class PaymentTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  targetType: 'dining_session' | 'service_submission' | 'laundry_order';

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

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
