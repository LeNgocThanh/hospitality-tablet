import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

export type ConversationLifecycleStatus = 'active' | 'idle' | 'closed' | 'reopened';
export type ConversationCloseReason = 'inactivity' | 'app_closed' | 'user_done' | 'handoff' | 'manual' | 'unknown';
export type SurveyStatus = 'pending' | 'sent' | 'submitted' | 'skipped';

@Entity('conversation_sessions')
@Index(['hotelId', 'sessionId'], { unique: true })
export class ConversationSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sessionId: string;

  @Column({ length: 10, default: 'vi' })
  lang: string;

  @Column({ default: 'active' })
  status: ConversationLifecycleStatus;

  @Column({ type: 'int', default: 0 })
  turns: number;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz' })
  lastActivityAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  idleSinceAt?: Date;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt?: Date;

  @Column({ nullable: true })
  closeReason?: ConversationCloseReason;

  @Column({ type: 'jsonb', default: '{}' })
  summary: Record<string, any>;

  @Column({ default: 'pending' })
  surveyStatus: SurveyStatus;

  @Column({ type: 'timestamptz', nullable: true })
  surveySentAt?: Date;

  @Column({ type: 'timestamptz', nullable: true })
  surveyRespondedAt?: Date;

  @Column({ type: 'jsonb', default: '{}' })
  context: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('conversation_surveys')
@Index(['hotelId', 'sessionId'], { unique: true })
export class ConversationSurvey {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sessionId: string;

  @Column({ type: 'int', nullable: true })
  score?: number;

  @Column({ nullable: true })
  label?: string;

  @Column({ type: 'text', nullable: true })
  comment?: string;

  @Column({ type: 'jsonb', default: '{}' })
  meta: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
