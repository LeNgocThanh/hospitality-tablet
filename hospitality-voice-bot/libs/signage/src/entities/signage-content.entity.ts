import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type SignageMediaType = 'image' | 'video';
export type SignageCtaType = 'none' | 'url' | 'service' | 'mini_app';

@Entity('signage_content')
@Index(['hotelId', 'enabled', 'priority'])
export class SignageContent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  hotelId: string;

  @Column({ type: 'jsonb', default: {} })
  title: Record<string, string>;

  @Column({ type: 'text', default: 'image' })
  mediaType: SignageMediaType;

  @Column()
  mediaUrl: string;

  @Column({ nullable: true })
  thumbnailUrl?: string;

  @Column({ type: 'int', default: 10 })
  durationSeconds: number;

  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  startsAt?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endsAt?: Date | null;

  @Column({ type: 'jsonb', default: {} })
  schedule: {
    days?: number[];
    timeRanges?: Array<{ start?: string; end?: string }>;
  };

  @Column({ type: 'jsonb', nullable: true })
  cta?: {
    type?: SignageCtaType;
    label?: Record<string, string>;
    url?: string;
    serviceKey?: string;
    appKey?: string;
    icon?: string;
  } | null;

  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
