import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, Index, ManyToOne, JoinColumn,
} from 'typeorm';
import { ServiceRegistry } from './service-registry.entity';

export type ServiceSubmissionStatus =
  | 'draft'
  | 'submitted'
  | 'acknowledged'
  | 'processing'
  | 'completed'
  | 'sent'
  | 'failed'
  | 'cancelled';

@Entity('service_submissions')
export class ServiceSubmission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  serviceId: string;

  @ManyToOne(() => ServiceRegistry, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'serviceId' })
  service: ServiceRegistry;

  @Column({ nullable: true })
  conversationId?: string;

  @Column({ nullable: true })
  lifecycleId?: string;

  @Column({ nullable: true })
  sessionId?: string;

  @Column({ nullable: true })
  sourceApiKeyId?: string;

  @Column({ nullable: true })
  sourceApiKeyLabel?: string;

  @Column({ nullable: true })
  sourceApiKeyType?: string;

  @Column({ type: 'varchar', default: 'submitted' })
  status: ServiceSubmissionStatus;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @Column({ type: 'jsonb', nullable: true })
  response?: Record<string, any>;

  @Column({ type: 'text', nullable: true })
  internalNote?: string;

  @Column({ nullable: true })
  assignedUserId?: string;

  @Column({ nullable: true })
  assignedUserName?: string;

  @Column({ nullable: true })
  assignedDepartmentKey?: string;

  @Column({ type: 'jsonb', nullable: true })
  assignedBy?: Record<string, any>;

  @Column({ type: 'timestamptz', nullable: true })
  assignedAt?: Date;

  @Column({ type: 'text', nullable: true })
  error?: string;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt?: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
