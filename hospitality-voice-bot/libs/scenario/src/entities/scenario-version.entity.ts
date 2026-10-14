import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, Index,
} from 'typeorm';

@Entity('scenario_versions')
@Index(['scenarioId', 'createdAt'])
@Index(['hotelId', 'createdAt'])
export class ScenarioVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  scenarioId: string;

  @Index()
  @Column()
  hotelId: string;

  @Column()
  scenarioName: string;

  @Column()
  versionNo: number;

  @Column({ default: 'manual' })
  source: 'create' | 'update' | 'delete' | 'import' | 'rollback' | 'manual';

  @Column({ type: 'jsonb' })
  snapshot: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
