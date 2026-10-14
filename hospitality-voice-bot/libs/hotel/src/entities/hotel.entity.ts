import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, OneToMany,
} from 'typeorm';

@Entity('hotels')
export class Hotel {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  slug: string;           // 'grand-palace-hanoi' — dùng làm hotelId trong API

  @Column()
  name: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  phone: string;

  @Column({ nullable: true })
  email: string;

  @Column({ type: 'simple-array', default: 'vi,en' })
  supportedLangs: string[];   // ngôn ngữ khách sạn hỗ trợ

  @Column({ default: true })
  isActive: boolean;

  // Settings JSON — lưu config riêng mỗi hotel
  @Column({ type: 'jsonb', default: '{}' })
  settings: Record<string, any>;
  // Ví dụ settings:
  // {
  //   ttsSpeed: 1.0,
  //   llmSystemPrompt: "...",
  //   ragScoreThreshold: 0.5,
  //   saveConversations: true,
  //   webhookUrl: "https://...",
  // }

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
