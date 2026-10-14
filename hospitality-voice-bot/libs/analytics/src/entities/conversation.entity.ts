import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, Index,
} from 'typeorm';

@Entity('conversations')
@Index(['hotelId', 'createdAt'])
@Index(['sessionId'])
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  hotelId: string;

  @Column()
  sessionId: string;

  @Column({ length: 10 })
  lang: string;            // 'vi' | 'en' | ...

  // ── Input ─────────────────────────────────────────────────────────────────
  @Column({ type: 'text', nullable: true })
  userText: string;        // null nếu hotel tắt saveConversations

  @Column({ default: false })
  hadAudio: boolean;       // input có audio không

  // ── Output ────────────────────────────────────────────────────────────────
  @Column({ type: 'text', nullable: true })
  botText: string;

  // ── RAG ───────────────────────────────────────────────────────────────────
  @Column({ default: false })
  ragHit: boolean;

  @Column({ default: 0 })
  ragChunks: number;

  // ── Performance metadata ──────────────────────────────────────────────────
  @Column({ nullable: true })
  sttDurationMs: number;

  @Column({ nullable: true })
  llmDurationMs: number;

  @Column({ nullable: true })
  ttsDurationMs: number;

  @Column()
  totalDurationMs: number;

  @Column({ length: 30 })
  llmProvider: string;     // 'ollama' | 'gemini'

  @Column({ length: 30 })
  ttsProvider: string;     // 'piper' | 'azure'

  @Column({ default: false })
  hadError: boolean;

  @Column({ type: 'text', nullable: true })
  errorMessage: string;

  @Column({ type: 'jsonb', default: '{}' })
  meta: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
