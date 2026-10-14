import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('identity_user_profiles')
export class IdentityUserProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column()
  userId: string;

  @Column({ nullable: true })
  avatarUrl?: string | null;

  @Column({ nullable: true })
  telegramChatId?: string | null;

  @Column({ nullable: true })
  telegramUsername?: string | null;

  @Column({ nullable: true })
  zaloUserId?: string | null;

  @Column({ nullable: true })
  zaloPhone?: string | null;

  @Column({ nullable: true })
  facebookId?: string | null;

  @Column({ nullable: true })
  facebookMessengerId?: string | null;

  @Column({ nullable: true })
  facebookProfileUrl?: string | null;

  @Column({ nullable: true })
  preferredNotifyChannel?: string | null;

  @Column({ default: true })
  notificationEnabled: boolean;

  @Column({ type: 'jsonb', default: '{}' })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
