import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('hotel_user_memberships')
@Index(['hotelId', 'userId'], { unique: true })
export class HotelUserMembership {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  userId: string;

  @Column({ type: 'jsonb', default: '[]' })
  roleKeys: string[];

  @Column({ type: 'jsonb', default: '[]' })
  permissions: string[];

  @Column({ type: 'jsonb', default: '[]' })
  departmentKeys: string[];

  @Column({ default: true })
  isActive: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
