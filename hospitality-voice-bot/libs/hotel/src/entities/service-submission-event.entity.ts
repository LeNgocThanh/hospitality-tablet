import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, Index, ManyToOne, JoinColumn,
} from 'typeorm';
import { ServiceSubmission } from './service-submission.entity';

@Entity('service_submission_events')
export class ServiceSubmissionEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  submissionId?: string;

  @ManyToOne(() => ServiceSubmission, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'submissionId' })
  submission?: ServiceSubmission;

  @Column()
  eventType: string;

  @Column({ type: 'jsonb', default: '{}' })
  payload: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
