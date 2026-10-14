import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type StaffAvailabilityStatus = 'upcoming_on' | 'idle' | 'available' | 'busy' | 'off_soon' | 'offwork';
export type StaffAvailabilityApprovalStatus = 'auto_approved' | 'pending' | 'approved' | 'rejected' | 'cancelled';

@Entity('staff_availability_overrides')
@Index(['hotelId', 'userId', 'departmentKey'])
export class StaffAvailabilityOverride {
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
  statusOverride?: StaffAvailabilityStatus;

  @Column({ nullable: true })
  overrideOnTime?: string;

  @Column({ nullable: true })
  overrideOffTime?: string;

  @Column({ nullable: true })
  reason?: string;

  @Column({ type: 'timestamptz', nullable: true })
  startsAt?: Date;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt?: Date;

  @Column({ default: 'auto_approved' })
  approvalStatus: StaffAvailabilityApprovalStatus;

  @Column({ nullable: true })
  approvedBy?: string;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt?: Date;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
