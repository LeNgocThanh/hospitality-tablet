import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type LostFoundCaseType = 'lost_report' | 'found_item';
export type LostFoundCaseStatus =
  | 'reported'
  | 'searching'
  | 'pending_guest_info'
  | 'not_found'
  | 'dormant'
  | 'reopened'
  | 'found'
  | 'matched'
  | 'return_scheduled'
  | 'returned'
  | 'archived'
  | 'cancelled';
export type LostFoundTaskStatus = 'open' | 'claimed' | 'done' | 'cancelled';
export type LostFoundLocationType = 'room' | 'restaurant' | 'lobby' | 'spa' | 'transport' | 'public_area' | 'back_of_house' | 'other';
export type LostFoundItemCategory = 'wallet' | 'phone' | 'clothes' | 'jewelry' | 'bag' | 'document' | 'electronics' | 'key' | 'other';
export type LostFoundStorageStatus = 'not_stored' | 'stored' | 'released' | 'disposed';

@Entity('lost_found_cases')
export class LostFoundCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  caseCode: string;

  @Column({ type: 'varchar', default: 'lost_report' })
  type: LostFoundCaseType;

  @Column({ type: 'varchar', default: 'reported' })
  status: LostFoundCaseStatus;

  @Column({ nullable: true })
  guestName?: string;

  @Column({ nullable: true })
  guestPhone?: string;

  @Column({ nullable: true })
  guestEmail?: string;

  @Column({ nullable: true })
  roomNumber?: string;

  @Column({ type: 'varchar', default: 'other' })
  locationType: LostFoundLocationType;

  @Column({ nullable: true })
  locationText?: string;

  @Column({ type: 'varchar', default: 'other' })
  itemCategory: LostFoundItemCategory;

  @Column({ nullable: true })
  itemName?: string;

  @Column({ type: 'text', nullable: true })
  description?: string;

  @Column({ nullable: true })
  lostAt?: Date;

  @Column({ nullable: true })
  foundAt?: Date;

  @Column({ nullable: true })
  reportedBy?: string;

  @Column({ type: 'jsonb', default: '[]' })
  attachments: any[];

  @Column({ nullable: true })
  matchedCaseId?: string;

  @Column({ nullable: true })
  returnMethod?: string;

  @Column({ nullable: true })
  returnNote?: string;

  @Column({ nullable: true })
  returnedAt?: Date;

  @Column({ type: 'varchar', default: 'not_stored' })
  storageStatus: LostFoundStorageStatus;

  @Column({ nullable: true })
  storageLocationId?: string;

  @Column({ nullable: true })
  storageCode?: string;

  @Column({ nullable: true })
  storageSlot?: string;

  @Column({ type: 'text', nullable: true })
  storageNote?: string;

  @Column({ nullable: true })
  storedAt?: Date;

  @Column({ nullable: true })
  storedByUserId?: string;

  @Column({ nullable: true })
  storedByName?: string;

  @Column({ nullable: true })
  releasedAt?: Date;

  @Column({ nullable: true })
  releasedByName?: string;

  @Column({ nullable: true })
  assignedUserId?: string;

  @Column({ nullable: true })
  assignedUserName?: string;

  @Column({ nullable: true })
  assignedDepartmentKey?: string;

  @Column({ nullable: true })
  assignedAt?: Date;

  @Column({ nullable: true })
  firstResponseDueAt?: Date;

  @Column({ nullable: true })
  initialSearchDueAt?: Date;

  @Column({ nullable: true })
  nextFollowUpAt?: Date;

  @Column({ nullable: true })
  retentionUntil?: Date;

  @Column({ nullable: true })
  returnDueAt?: Date;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('lost_found_tasks')
export class LostFoundTask {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  caseId: string;

  @Index()
  @Column()
  taskCode: string;

  @Column()
  title: string;

  @Column({ type: 'varchar', default: 'open' })
  status: LostFoundTaskStatus;

  @Column({ nullable: true })
  assignedUserId?: string;

  @Column({ nullable: true })
  assignedUserName?: string;

  @Column({ nullable: true })
  assignedDepartmentKey?: string;

  @Column({ nullable: true })
  dueAt?: Date;

  @Column({ nullable: true })
  completedAt?: Date;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('lost_found_events')
export class LostFoundEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  caseId: string;

  @Column({ nullable: true })
  taskId?: string;

  @Column()
  eventType: string;

  @Column({ nullable: true })
  fromStatus?: string;

  @Column({ nullable: true })
  toStatus?: string;

  @Column({ nullable: true })
  actor?: string;

  @Column({ nullable: true })
  note?: string;

  @Column({ type: 'jsonb', default: '[]' })
  attachments: any[];

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('lost_found_storage_locations')
export class LostFoundStorageLocation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  code: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string>;

  @Column({ nullable: true })
  locationText?: string;

  @Column({ nullable: true })
  departmentKey?: string;

  @Column({ nullable: true })
  managerName?: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
