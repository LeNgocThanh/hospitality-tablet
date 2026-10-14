import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, Index,
} from 'typeorm';

export type WebhookEvent = 'conversation.created' | 'conversation.error';

@Entity('webhooks')
export class Webhook {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column()
  url: string;

  @Column()
  secret: string;          // HMAC secret — dùng để sign payload

  @Column({ type: 'simple-array', default: 'conversation.created' })
  events: WebhookEvent[];

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  failureCount: number;    // reset khi thành công

  @Column({ nullable: true })
  lastTriggeredAt: Date;

  @Column({ nullable: true })
  lastErrorAt: Date;

  @Column({ type: 'text', nullable: true })
  lastError: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
