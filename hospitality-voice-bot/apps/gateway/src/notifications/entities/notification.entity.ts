import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';
export type NotificationStatus = 'unread' | 'read' | 'archived';

@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column({ nullable: true })
  userId?: string | null;

  @Index()
  @Column({ nullable: true })
  departmentKey?: string | null;

  @Column({ nullable: true })
  roleKey?: string | null;

  @Column()
  eventType: string;

  @Column()
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ default: 'normal' })
  priority: NotificationPriority;

  @Index()
  @Column({ default: 'unread' })
  status: NotificationStatus;

  @Column({ nullable: true })
  sourceType?: string | null;

  @Column({ nullable: true })
  sourceId?: string | null;

  @Column({ nullable: true })
  actionUrl?: string | null;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @Column({ nullable: true })
  readAt?: Date | null;

  @Column({ nullable: true })
  archivedAt?: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
