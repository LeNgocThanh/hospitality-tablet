import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, Index,
} from 'typeorm';
import { ScenarioTrigger, ScenarioAction } from '../scenario.types';

@Entity('scenarios')
@Index(['hotelId', 'isActive', 'priority'])
export class Scenario {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  description: string;

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 100 })
  priority: number;           // 1 = cao nhất

  @Column({ type: 'jsonb' })
  triggers: ScenarioTrigger[];

  @Column({ default: 'any' })
  triggerMode: 'any' | 'all';

  @Column({ type: 'jsonb' })
  actions: ScenarioAction[];

  @Column({ type: 'simple-array', nullable: true })
  langs: string[];            // null = tất cả ngôn ngữ

  @Column({ type: 'jsonb', nullable: true })
  timeRange: { start: string; end: string; timezone: string } | null;

  @Column({ default: false })
  stopOnMatch: boolean;

  // Stats
  @Column({ default: 0 })
  matchCount: number;

  @Column({ nullable: true })
  lastMatchedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
