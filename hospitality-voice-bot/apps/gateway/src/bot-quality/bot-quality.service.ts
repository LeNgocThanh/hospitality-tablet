import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OrchestratorService } from '../orchestrator/orchestrator.service';
import { BotTestCase } from './entities/bot-test-case.entity';

type SaveBotTestCaseInput = {
  hotelId: string;
  name?: string;
  source?: string;
  sourceId?: string;
  lang?: string;
  question?: string;
  expectedSource?: string;
  expectedAnswer?: string;
  expectedKeywords?: string[];
  metadata?: Record<string, any>;
  enabled?: boolean;
};

@Injectable()
export class BotQualityService {
  constructor(
    @InjectRepository(BotTestCase) private readonly cases: Repository<BotTestCase>,
    private readonly orchestrator: OrchestratorService,
  ) {}

  async list(hotelId: string, input: { enabled?: string; source?: string; search?: string }) {
    const query = this.cases.createQueryBuilder('testCase')
      .where('testCase.hotelId = :hotelId', { hotelId })
      .orderBy('testCase.createdAt', 'DESC');

    if (input.enabled === 'true') query.andWhere('testCase.enabled = true');
    if (input.enabled === 'false') query.andWhere('testCase.enabled = false');
    if (input.source) query.andWhere('testCase.source = :source', { source: input.source });
    if (input.search) {
      query.andWhere('(testCase.question ILIKE :search OR testCase.name ILIKE :search)', { search: `%${input.search}%` });
    }

    return query.getMany();
  }

  async create(input: SaveBotTestCaseInput) {
    if (!input.hotelId) throw new BadRequestException('hotelId is required');
    if (!input.question?.trim()) throw new BadRequestException('question is required');
    const item = this.cases.create(this.normalizeInput(input));
    return this.cases.save(item);
  }

  async update(id: string, input: SaveBotTestCaseInput) {
    const item = await this.cases.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Bot test case not found');
    Object.assign(item, this.normalizeInput({ ...input, hotelId: item.hotelId }, false));
    return this.cases.save(item);
  }

  async delete(id: string) {
    await this.cases.delete(id);
    return { deleted: true };
  }

  async run(hotelId: string, id: string) {
    const item = await this.cases.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('Bot test case not found');
    if (!item.enabled) throw new BadRequestException('Bot test case is disabled');

    const startedAt = Date.now();
    try {
      const response = await this.orchestrator.handleVoiceChatDryRun({
        hotelId,
        sessionId: `bot-quality-${item.id}`,
        text: item.question,
        preferredLang: item.lang as any,
      });
      const durationMs = Date.now() - startedAt;
      const result = this.evaluate(item, response, durationMs);
      item.lastStatus = result.status;
      item.lastResult = result;
      item.lastRunAt = new Date();
      await this.cases.save(item);
      return result;
    } catch (error: any) {
      const result = {
        status: 'error',
        passed: false,
        durationMs: Date.now() - startedAt,
        error: error?.message ?? 'Unknown error',
      };
      item.lastStatus = 'error';
      item.lastResult = result;
      item.lastRunAt = new Date();
      await this.cases.save(item);
      return result;
    }
  }

  private normalizeInput(input: SaveBotTestCaseInput, requireQuestion = true) {
    if (requireQuestion && !input.question?.trim()) throw new BadRequestException('question is required');
    return {
      hotelId: input.hotelId,
      name: input.name?.trim() || undefined,
      source: input.source?.trim() || 'manual',
      sourceId: input.sourceId?.trim() || undefined,
      lang: input.lang?.trim() || 'vi',
      question: input.question?.trim(),
      expectedSource: input.expectedSource?.trim() || undefined,
      expectedAnswer: input.expectedAnswer?.trim() || undefined,
      expectedKeywords: Array.isArray(input.expectedKeywords) ? input.expectedKeywords.map(item => String(item).trim()).filter(Boolean) : [],
      metadata: input.metadata ?? {},
      enabled: input.enabled ?? true,
    };
  }

  private evaluate(item: BotTestCase, response: any, durationMs: number) {
    const text = String(response?.text ?? '');
    const lowerText = text.toLowerCase();
    const checks: Array<Record<string, any>> = [];

    if (item.expectedSource) {
      const actualSource = String(response?.meta?.source ?? response?.meta?.route ?? response?.meta?.winner?.type ?? '');
      checks.push({
        type: 'source',
        expected: item.expectedSource,
        actual: actualSource || null,
        passed: actualSource.toLowerCase().includes(item.expectedSource.toLowerCase()),
      });
    }

    for (const keyword of item.expectedKeywords ?? []) {
      checks.push({
        type: 'keyword',
        expected: keyword,
        passed: lowerText.includes(keyword.toLowerCase()),
      });
    }

    if (item.lang) {
      checks.push({
        type: 'language',
        expected: item.lang,
        passed: !this.hasObviousLanguageMix(text, item.lang),
      });
    }

    checks.push({
      type: 'placeholder',
      passed: !/\[[^\]]+\]|\{[^}]+\}|unavailable/i.test(text),
    });

    const passed = checks.every(check => check.passed !== false);
    return {
      testCaseId: item.id,
      status: passed ? 'passed' : 'failed',
      passed,
      durationMs,
      answer: text,
      meta: response?.meta ?? {},
      checks,
      ranAt: new Date().toISOString(),
    };
  }

  private hasObviousLanguageMix(text: string, lang: string) {
    if (lang !== 'vi') return false;
    return /\b(overcast|unavailable|mixed conditions|hello|please|sorry)\b/i.test(text);
  }
}
