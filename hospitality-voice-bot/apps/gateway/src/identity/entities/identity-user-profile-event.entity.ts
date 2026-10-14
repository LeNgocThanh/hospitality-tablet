import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('identity_user_profile_events')
export class IdentityUserProfileEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  userId: string;

  @Column({ nullable: true })
  actorUserId?: string | null;

  @Column()
  eventType: string;

  @Column({ type: 'jsonb', default: '[]' })
  changedFields: string[];

  @Column({ type: 'jsonb', default: '{}' })
  before: Record<string, any>;

  @Column({ type: 'jsonb', default: '{}' })
  after: Record<string, any>;

  @Column({ nullable: true })
  ip?: string | null;

  @Column({ nullable: true })
  userAgent?: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
