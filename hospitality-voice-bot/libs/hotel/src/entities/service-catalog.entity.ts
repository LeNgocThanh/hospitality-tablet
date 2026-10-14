import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';

@Entity('service_catalogs')
export class ServiceCatalog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column()
  serviceKey: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ nullable: true })
  icon?: string;

  @Index()
  @Column({ default: 'general' })
  groupKey: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ type: 'jsonb', default: '[]' })
  defaultTriggers: string[];

  @Column({ type: 'jsonb', default: '{}' })
  defaultCta: Record<string, any>;

  @Column({ type: 'jsonb', default: '[]' })
  defaultFormSchema: Record<string, any>[];

  @Column({ type: 'jsonb', default: '{}' })
  defaultMetadata: Record<string, any>;

  @Column({ default: 'service_submission' })
  statusDomain: string;

  @Column({ nullable: true })
  statusWorkflowKey?: string;

  @Column({ nullable: true })
  departmentKey?: string;

  @Column({ type: 'jsonb', default: '[]' })
  departmentKeys: string[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
