import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type RestaurantTableStatus = 'active' | 'inactive' | 'maintenance';

@Entity('restaurant_tables')
export class RestaurantTable {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Index()
  @Column()
  tableCode: string;

  @Column()
  label: string;

  @Column({ nullable: true })
  area?: string;

  @Column({ type: 'int', nullable: true })
  seats?: number;

  @Column({ type: 'varchar', default: 'active' })
  status: RestaurantTableStatus;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
