import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type ExpenseSourceType = 'maintenance_ticket' | 'service_submission' | 'laundry_order' | 'food_order' | 'other';
export type ExpenseCategory = 'material' | 'labor' | 'vendor' | 'service' | 'other';
export type ExpenseRecordStatus = 'draft' | 'pending_approval' | 'auto_approved' | 'approved' | 'rejected' | 'voided';
export type ExpenseApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

@Entity('expense_records')
export class ExpenseRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sourceType: ExpenseSourceType;

  @Index()
  @Column()
  sourceId: string;

  @Column({ nullable: true })
  sourceEventId?: string;

  @Index()
  @Column({ nullable: true })
  approvalRequestId?: string;

  @Column({ nullable: true })
  departmentKey?: string;

  @Column({ type: 'varchar', default: 'other' })
  category: ExpenseCategory;

  @Column()
  itemName: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 1 })
  quantity: string;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0 })
  unitCost: string;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0 })
  amount: string;

  @Column({ default: 'VND' })
  currency: string;

  @Index()
  @Column({ type: 'varchar', default: 'draft' })
  status: ExpenseRecordStatus;

  @Column({ nullable: true })
  requestedByUserId?: string;

  @Column({ nullable: true })
  requestedByName?: string;

  @Column({ nullable: true })
  approvedByUserId?: string;

  @Column({ nullable: true })
  approvedByName?: string;

  @Column({ nullable: true })
  approvedAt?: Date;

  @Column({ nullable: true })
  rejectedByUserId?: string;

  @Column({ nullable: true })
  rejectedByName?: string;

  @Column({ nullable: true })
  rejectedAt?: Date;

  @Column({ nullable: true })
  rejectedReason?: string;

  @Column({ type: 'jsonb', default: '[]' })
  attachments: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('expense_approval_requests')
export class ExpenseApprovalRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sourceType: ExpenseSourceType;

  @Index()
  @Column()
  sourceId: string;

  @Column({ nullable: true })
  sourceEventId?: string;

  @Column({ nullable: true })
  departmentKey?: string;

  @Column({ type: 'varchar', default: 'mixed' })
  approvalType: 'material' | 'labor' | 'vendor' | 'mixed' | 'other';

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  status: ExpenseApprovalStatus;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0 })
  amount: string;

  @Column({ default: 'VND' })
  currency: string;

  @Column({ type: 'text', nullable: true })
  reason?: string;

  @Column({ nullable: true })
  requestedByUserId?: string;

  @Column({ nullable: true })
  requestedByName?: string;

  @Column({ nullable: true })
  approvedByUserId?: string;

  @Column({ nullable: true })
  approvedByName?: string;

  @Column({ nullable: true })
  approvedAt?: Date;

  @Column({ nullable: true })
  rejectedByUserId?: string;

  @Column({ nullable: true })
  rejectedByName?: string;

  @Column({ nullable: true })
  rejectedAt?: Date;

  @Column({ type: 'text', nullable: true })
  rejectedReason?: string;

  @Column({ type: 'jsonb', default: '[]' })
  items: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  attachments: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '{}' })
  approvalPolicy: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
