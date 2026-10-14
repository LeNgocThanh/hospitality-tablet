import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type FoodPromotionDiscountType = 'percent' | 'fixed';
export type FoodPromotionApplyMode = 'order' | 'matching_items' | 'first_n_items';

@Entity('food_promotion_rules')
export class FoodPromotionRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  code: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'text', nullable: true })
  description?: string;

  @Column({ type: 'jsonb', default: '[]' })
  media: Array<{ type: 'image' | 'video'; url: string; title?: Record<string, string> | string; publicId?: string; resourceType?: string; originalName?: string }>;

  @Column({ default: true })
  enabled: boolean;

  @Column({ default: false })
  autoApply: boolean;

  @Column({ type: 'varchar', default: 'percent' })
  discountType: FoodPromotionDiscountType;

  @Column({ type: 'varchar', default: 'order' })
  applyMode: FoodPromotionApplyMode;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  discountValue: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  maxDiscount: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  minSubtotal: string;

  @Column({ default: false })
  stackable: boolean;

  @Column({ type: 'varchar', nullable: true })
  stackGroup?: string;

  @Column({ type: 'jsonb', default: '{}' })
  limits: Record<string, any>;

  @Column({ type: 'int', default: 0 })
  usageCount: number;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  budgetUsed: string;

  @Column({ type: 'timestamptz', nullable: true })
  startsAt?: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endsAt?: Date;

  @Column({ type: 'jsonb', default: '{}' })
  schedule: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  scope: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @Column({ type: 'int', default: 100 })
  priority: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
