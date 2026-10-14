import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('food_categories')
export class FoodCategory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  key: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
