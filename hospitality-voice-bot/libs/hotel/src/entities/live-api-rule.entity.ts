import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity('live_api_rules')
export class LiveApiRuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column()
  name: string;

  @Column()
  kind: string;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column()
  source: string;

  @Column({ nullable: true })
  provider?: string;

  @Column({ type: 'jsonb', default: '{}' })
  config: Record<string, any>;

  @Column({ type: 'simple-array', default: '' })
  fallbackTo: string[];

  @Column({ nullable: true })
  defaultValue?: string;

  @Column({ type: 'jsonb', nullable: true })
  noDataMessage?: Record<string, string> | string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
