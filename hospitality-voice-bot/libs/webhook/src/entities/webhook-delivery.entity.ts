import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, Index, ManyToOne, JoinColumn,
} from 'typeorm';
import { Webhook } from './webhook.entity';

@Entity('webhook_deliveries')
@Index(['webhookId', 'createdAt'])
export class WebhookDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  webhookId: string;

  @ManyToOne(() => Webhook)
  @JoinColumn({ name: 'webhookId' })
  webhook: Webhook;

  @Column()
  event: string;

  @Column({ type: 'jsonb' })
  payload: Record<string, any>;

  @Column({ default: false })
  success: boolean;

  @Column({ nullable: true })
  statusCode: number;

  @Column({ type: 'text', nullable: true })
  responseBody: string;

  @Column({ nullable: true })
  durationMs: number;

  @Column({ default: 0 })
  attempt: number;       // 1, 2, 3 — retry

  @Column({ nullable: true })
  nextRetryAt: Date;

  @CreateDateColumn()
  createdAt: Date;
}
