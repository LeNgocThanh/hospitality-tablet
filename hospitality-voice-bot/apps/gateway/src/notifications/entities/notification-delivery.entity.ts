import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('notification_deliveries')
export class NotificationDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  notificationId: string;

  @Column()
  channel: string;

  @Column()
  targetType: string;

  @Column({ nullable: true })
  targetId?: string | null;

  @Column({ default: 'pending' })
  status: 'pending' | 'sent' | 'failed';

  @Column({ nullable: true })
  error?: string | null;

  @Column({ type: 'jsonb', default: '{}' })
  response: Record<string, any>;

  @Column({ nullable: true })
  sentAt?: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
