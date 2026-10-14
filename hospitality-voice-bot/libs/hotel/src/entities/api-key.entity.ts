import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { Hotel } from './hotel.entity';

export type ApiKeyType = 'tablet' | 'staff_device' | 'integration' | 'readonly';
export type ApiKeyLocationType = 'room' | 'table' | 'lobby' | 'public';

@Entity('api_keys')
export class ApiKey {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column()
  key: string;             // 'vbot_xxxx...'

  @Column()
  label: string;           // 'Tablet sảnh tầng 1'

  @Column({ type: 'varchar', default: 'tablet' })
  type: ApiKeyType;

  @Column({ type: 'jsonb', default: '[]' })
  scopes: string[];

  @Column({ type: 'varchar', nullable: true })
  department?: string;

  @Column({ type: 'jsonb', default: '{}' })
  context: {
    locationType?: ApiKeyLocationType;
    roomNumber?: string;
    tableCode?: string;
    displayLabel?: string;
  };

  @Column()
  hotelId: string;

  @ManyToOne(() => Hotel)
  @JoinColumn({ name: 'hotelId', referencedColumnName: 'slug' })
  hotel: Hotel;

  @Column({ default: true })
  isActive: boolean;

  @Column({ nullable: true })
  lastUsedAt: Date;

  @Column({ default: 0 })
  requestCount: number;

  @CreateDateColumn()
  createdAt: Date;
}
