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

  /** Tăng lên để vô hiệu QR in cũ (khi QR bị chụp/lộ). QR bàn chứa version này kèm chữ ký. */
  @Column({ type: 'int', default: 1 })
  qrVersion: number;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
