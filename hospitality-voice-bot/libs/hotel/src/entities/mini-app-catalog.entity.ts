import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';

@Entity('mini_app_catalogs')
export class MiniAppCatalog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column()
  appKey: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ nullable: true })
  icon?: string;

  @Column({ nullable: true })
  route?: string;

  @Column({ nullable: true })
  url?: string;

  @Column({ default: 'iframe' })
  launchMode: 'iframe' | 'micro_frontend' | 'external';

  @Column({ default: 'modal' })
  openMode: 'modal' | 'full_screen' | 'new_tab' | 'inline';

  @Column({ default: true })
  supportsIframe: boolean;

  @Column({ type: 'jsonb', default: '[]' })
  allowedOrigins: string[];

  @Index()
  @Column({ default: 'guest_app' })
  groupKey: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ type: 'jsonb', default: '[]' })
  triggerKeywords: string[];

  @Column({ type: 'jsonb', default: '[]' })
  intentKeys: string[];

  @Column({ type: 'jsonb', nullable: true })
  fallbackText?: Record<string, string> | string;

  @Column({ type: 'int', default: 1 })
  routingPriority: number;

  @Column({ default: 'mini_app' })
  statusDomain: string;

  @Column({ nullable: true })
  statusWorkflowKey?: string;

  @Column({ nullable: true })
  departmentKey?: string;

  @Column({ type: 'jsonb', default: '[]' })
  departmentKeys: string[];

  @Column({ default: 'pool' })
  assignmentMode: 'pool' | 'manual' | 'auto_suggest' | 'auto_assign';

  @Column({ type: 'jsonb', default: '{}' })
  defaultAssigneePolicy: Record<string, any>;

  @Column({ type: 'jsonb', default: '[]' })
  terminalStatuses: string[];

  @Column({ type: 'jsonb', default: '[]' })
  cancelableStatuses: string[];

  @Column({ type: 'jsonb', default: '[]' })
  paymentStatuses: string[];

  @Column({ type: 'jsonb', default: '{}' })
  sla: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  notificationRules: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  escalationRules: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  permissions: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  requiredScopes: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  contextSchema: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  eventSchema: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  inboxMapping: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  payment: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  ui: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
