import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type StaffAttendanceType = 'check_in' | 'check_out';
export type StaffAttendanceStatus = 'valid' | 'rejected' | 'pending_review' | 'manual';

@Entity('staff_attendance_records')
export class StaffAttendanceRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  hotelId: string;

  @Column()
  userId: string;

  @Column({ default: 'all' })
  departmentKey: string;

  @Column()
  type: StaffAttendanceType;

  @Column({ default: 'valid' })
  status: StaffAttendanceStatus;

  @Column({ type: 'double precision', nullable: true })
  latitude?: number;

  @Column({ type: 'double precision', nullable: true })
  longitude?: number;

  @Column({ type: 'double precision', nullable: true })
  accuracyMeters?: number;

  @Column({ type: 'double precision', nullable: true })
  distanceMeters?: number;

  @Column({ nullable: true })
  photoUrl?: string;

  @Column({ nullable: true })
  photoPublicId?: string;

  @Column({ default: 'mobile' })
  source: string;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: {} })
  actor: Record<string, any>;

  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
