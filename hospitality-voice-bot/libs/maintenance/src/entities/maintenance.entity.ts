import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type MaintenanceTicketStatus =
  | 'submitted'
  | 'triaged'
  | 'inspection_started'
  | 'inspected'
  | 'approval_required'
  | 'approved'
  | 'rejected'
  | 'accepted'
  | 'inspecting'
  | 'repair_started'
  | 'waiting_parts'
  | 'fixing'
  | 'repaired'
  | 'verification_required'
  | 'resolved'
  | 'verified'
  | 'completed'
  | 'cancelled'
  | 'cannot_access_room'
  | 'duplicate'
  | 'external_vendor_required'
  | 'on_hold';

export type MaintenanceSeverity = 'low' | 'medium' | 'high' | 'urgent';
export type MaintenanceLocationType = 'room' | 'public_area' | 'restaurant' | 'back_of_house' | 'other';
export type MaintenanceWorkStage = 'triage' | 'inspection' | 'approval' | 'repair' | 'parts' | 'verification' | 'completion' | 'general';
export type MaintenanceKnowledgeCaseStatus = 'draft' | 'reviewing' | 'approved' | 'published' | 'rejected' | 'archived';
export type MaintenanceKnowledgePublicationTarget = 'tip' | 'checklist' | 'playbook' | 'internal_rag';

@Entity('maintenance_categories')
export class MaintenanceCategory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  key: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ nullable: true })
  icon?: string;

  @Column({ default: 100 })
  priority: number;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('maintenance_tickets')
export class MaintenanceTicket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  ticketCode: string;

  @Index()
  @Column({ nullable: true })
  categoryId?: string;

  @Column({ type: 'jsonb', default: '{}' })
  title: Record<string, string> | string;

  @Column({ type: 'text', nullable: true })
  description?: string;

  @Column({ type: 'varchar', default: 'medium' })
  severity: MaintenanceSeverity;

  @Column({ type: 'varchar', default: 'room' })
  locationType: MaintenanceLocationType;

  @Column({ nullable: true })
  roomNumber?: string;

  @Column({ nullable: true })
  area?: string;

  @Column({ nullable: true })
  assetCode?: string;

  @Column({ nullable: true })
  reporterName?: string;

  @Column({ nullable: true })
  reporterPhone?: string;

  @Column({ type: 'varchar', default: 'submitted' })
  status: MaintenanceTicketStatus;

  @Column({ default: 0 })
  priority: number;

  @Column({ nullable: true })
  assignedUserId?: string;

  @Column({ nullable: true })
  assignedUserName?: string;

  @Column({ nullable: true })
  assignedDepartmentKey?: string;

  @Column({ nullable: true })
  assignedAt?: Date;

  @Column({ nullable: true })
  responseDueAt?: Date;

  @Column({ nullable: true })
  completionDueAt?: Date;

  @Column({ nullable: true })
  respondedAt?: Date;

  @Column({ nullable: true })
  acceptedAt?: Date;

  @Column({ nullable: true })
  resolvedAt?: Date;

  @Column({ nullable: true })
  completedAt?: Date;

  @Column({ nullable: true })
  resolutionNote?: string;

  @Column({ nullable: true })
  internalNote?: string;

  @Column({ nullable: true })
  inspectedAt?: Date;

  @Column({ nullable: true })
  repairStartedAt?: Date;

  @Column({ nullable: true })
  repairedAt?: Date;

  @Column({ nullable: true })
  verifiedAt?: Date;

  @Column({ type: 'varchar', nullable: true })
  approvalStatus?: 'none' | 'required' | 'approved' | 'rejected';

  @Column({ type: 'jsonb', default: '[]' })
  materials: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  laborItems: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '{}' })
  costSummary: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  checklistState: Record<string, any>;

  @Column({ type: 'jsonb', default: '[]' })
  attachments: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('maintenance_ticket_events')
export class MaintenanceTicketEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  ticketId: string;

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

  @Column({ nullable: true })
  stage?: MaintenanceWorkStage;

  @Column({ type: 'jsonb', default: '[]' })
  attachments: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  materials: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  laborItems: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '{}' })
  cost: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  approval: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  checklist: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('maintenance_knowledge_cases')
export class MaintenanceKnowledgeCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sourceTicketId: string;

  @Index()
  @Column({ nullable: true })
  categoryId?: string;

  @Index()
  @Column({ type: 'varchar', default: 'draft' })
  status: MaintenanceKnowledgeCaseStatus;

  @Column({ type: 'jsonb', default: '{}' })
  title: Record<string, string> | string;

  @Column({ type: 'text', nullable: true })
  problemSummary?: string;

  @Column({ type: 'jsonb', default: '[]' })
  symptoms: string[];

  @Column({ type: 'text', nullable: true })
  rootCause?: string;

  @Column({ type: 'jsonb', default: '[]' })
  diagnosisSteps: string[];

  @Column({ type: 'jsonb', default: '[]' })
  solutionSteps: string[];

  @Column({ type: 'jsonb', default: '[]' })
  checklist: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  tools: Array<Record<string, any>>;

  @Column({ type: 'jsonb', default: '[]' })
  materials: Array<Record<string, any>>;

  @Column({ type: 'text', nullable: true })
  safetyNotes?: string;

  @Column({ nullable: true })
  estimatedTimeMinutes?: number;

  @Column({ type: 'jsonb', default: '{}' })
  costRange: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  applicability: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  sourceSnapshot: Record<string, any>;

  @Column({ default: false })
  llmGenerated: boolean;

  @Column({ nullable: true })
  createdBy?: string;

  @Column({ nullable: true })
  reviewedBy?: string;

  @Column({ nullable: true })
  reviewedAt?: Date;

  @Column({ nullable: true })
  publishedAt?: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('maintenance_knowledge_publications')
export class MaintenanceKnowledgePublication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  caseId: string;

  @Index()
  @Column()
  hotelId: string;

  @Column({ type: 'varchar' })
  targetType: MaintenanceKnowledgePublicationTarget;

  @Column({ nullable: true })
  targetId?: string;

  @Column({ type: 'varchar', default: 'published' })
  status: 'published' | 'failed';

  @Column({ type: 'jsonb', default: '{}' })
  payloadSnapshot: Record<string, any>;

  @Column({ nullable: true })
  publishedBy?: string;

  @CreateDateColumn()
  publishedAt: Date;

  @CreateDateColumn()
  createdAt: Date;
}
