import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';

@Entity('status_catalogs')
@Index(['domain', 'value'], { unique: true })
export class StatusCatalog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  domain: string;

  @Column()
  value: string;

  @Column({ type: 'jsonb', default: '{}' })
  label: Record<string, string> | string;

  @Column({ default: 'active' })
  group: 'active' | 'ended' | 'error' | string;

  @Column({ default: false })
  terminal: boolean;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ nullable: true })
  color?: string;

  @Column({ nullable: true })
  icon?: string;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
