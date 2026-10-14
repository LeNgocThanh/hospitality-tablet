import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type FoodItemType = 'item' | 'combo';

@Entity('food_items')
export class FoodItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  sku: string;

  @Column({ type: 'varchar', default: 'item' })
  type: FoodItemType;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', nullable: true })
  description?: Record<string, string> | string;

  @Index()
  @Column({ nullable: true })
  categoryId?: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  price: string;

  @Column({ type: 'varchar', default: 'VND' })
  currency: string;

  @Column({ type: 'jsonb', default: '[]' })
  media: Array<{ type: 'image' | 'video'; url: string; title?: Record<string, string> | string; publicId?: string; resourceType?: string; originalName?: string }>;

  @Column({ type: 'jsonb', default: '[]' })
  tags: string[];

  @Column({ type: 'jsonb', default: '[]' })
  comboItems: Array<{ itemId: string; quantity: number; groupKey?: string; required?: boolean }>;

  @Column({ type: 'jsonb', default: '{}' })
  options: Record<string, any>;

  @Column({ default: true })
  enabled: boolean;

  @Column({ default: true })
  available: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
