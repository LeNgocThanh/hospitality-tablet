import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('staff_availability_events')
@Index(['hotelId', 'userId', 'departmentKey'])
export class StaffAvailabilityEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  userId: string;

  @Index()
  @Column({ default: 'all' })
  departmentKey: string;

  @Column()
  eventType: string;

  @Column({ nullable: true })
  previousStatus?: string;

  @Column({ nullable: true })
  nextStatus?: string;

  @Column({ nullable: true })
  reason?: string;

  @Column({ type: 'jsonb', default: '{}' })
  actor: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
