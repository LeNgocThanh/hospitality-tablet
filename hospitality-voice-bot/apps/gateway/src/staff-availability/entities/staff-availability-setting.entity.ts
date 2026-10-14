import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('staff_availability_settings')
@Index(['hotelId', 'userId', 'departmentKey'], { unique: true })
export class StaffAvailabilitySetting {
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

  @Column({ nullable: true })
  defaultOnTime?: string;

  @Column({ nullable: true })
  defaultOffTime?: string;

  @Column({ type: 'jsonb', default: '[1,2,3,4,5,6,0]' })
  workDays: number[];

  @Column({ default: 'Asia/Ho_Chi_Minh' })
  timezone: string;

  @Column({ default: 30 })
  offSoonMinutes: number;

  @Column({ default: true })
  autoStatusEnabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
