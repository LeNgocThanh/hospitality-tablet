import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('identity_roles')
@Index(['hotelId', 'roleKey'], { unique: true })
export class IdentityRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: true })
  hotelId?: string;

  @Column()
  roleKey: string;

  @Column({ type: 'jsonb', default: '{}' })
  name: Record<string, string> | string;

  @Column({ type: 'jsonb', default: '[]' })
  permissions: string[];

  @Column({ default: true })
  enabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
