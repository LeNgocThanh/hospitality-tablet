import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('notification_rules')
export class NotificationRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column()
  name: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ default: 100 })
  priority: number;

  @Column({ type: 'jsonb', default: '{}' })
  conditions: Record<string, any>;

  @Column({ type: 'jsonb', default: '[]' })
  targets: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  channels: string[];

  @Column({ type: 'jsonb', default: '{}' })
  template: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
