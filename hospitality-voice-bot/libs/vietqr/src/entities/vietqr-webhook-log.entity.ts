import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type VietqrWebhookLogStatus = 'matched' | 'within_tolerance' | 'partial' | 'overpaid' | 'unmatched' | 'amount_mismatch' | 'duplicate' | 'ignored' | 'error';

@Entity('vietqr_webhook_logs')
export class VietqrWebhookLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column({ type: 'varchar', default: 'generic' })
  provider: string;

  @Index()
  @Column({ type: 'varchar', default: 'unmatched' })
  status: VietqrWebhookLogStatus;

  @Column({ nullable: true })
  diningSessionId?: string;

  @Index()
  @Column({ nullable: true })
  transactionId?: string;

  @Index()
  @Column({ nullable: true })
  reference?: string;

  @Column({ nullable: true })
  content?: string;

  @Column({ nullable: true })
  amount?: string;

  @Column({ nullable: true })
  currency?: string;

  @Column({ nullable: true })
  error?: string;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
