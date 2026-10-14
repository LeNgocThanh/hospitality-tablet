import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('bot_quality_test_cases')
@Index(['hotelId', 'enabled'])
export class BotTestCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column({ nullable: true })
  name?: string;

  @Column({ default: 'manual' })
  source: string;

  @Column({ nullable: true })
  sourceId?: string;

  @Column({ default: 'vi' })
  lang: string;

  @Column({ type: 'text' })
  question: string;

  @Column({ nullable: true })
  expectedSource?: string;

  @Column({ type: 'text', nullable: true })
  expectedAnswer?: string;

  @Column({ type: 'jsonb', default: '[]' })
  expectedKeywords: string[];

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @Column({ default: true })
  enabled: boolean;

  @Column({ nullable: true })
  lastStatus?: string;

  @Column({ type: 'jsonb', nullable: true })
  lastResult?: Record<string, any>;

  @Column({ type: 'timestamptz', nullable: true })
  lastRunAt?: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
