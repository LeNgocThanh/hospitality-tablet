import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, Index,
} from 'typeorm';

@Entity('service_registries')
export class ServiceRegistry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  serviceKey: string;

  @Index()
  @Column({ nullable: true })
  catalogKey?: string;

  @Column({ nullable: true })
  statusWorkflowKey?: string;

  @Column({ nullable: true })
  departmentKey?: string;

  @Column({ type: 'jsonb', default: '[]' })
  departmentKeys: string[];

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ type: 'jsonb', default: '[]' })
  triggers: string[];

  @Column({ type: 'jsonb', default: '{}' })
  cta: Record<string, any>;

  @Column({ type: 'jsonb', default: '[]' })
  formSchema: Record<string, any>[];

  @Column({ type: 'jsonb', nullable: true })
  endpoint?: Record<string, any>;

  @Column({ type: 'jsonb', nullable: true })
  fallbackText?: Record<string, string> | string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
