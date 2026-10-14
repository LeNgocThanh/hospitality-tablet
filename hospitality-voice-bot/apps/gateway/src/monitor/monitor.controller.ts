import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/auth.guard';
import { Public } from '../auth/auth.guard';
import * as os from 'os';
import axios from 'axios';

@ApiTags('Monitor')
@Controller('v1/admin/monitor')
export class MonitorController {

  // ── Public health (cho Nginx healthcheck) ──────────────────────────────────
  @Public()
  @Get('ping')
  ping() { return { status: 'ok', ts: Date.now() }; }

  // ── System stats ───────────────────────────────────────────────────────────
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('system')
  @ApiOperation({ summary: 'CPU, RAM, uptime' })
  getSystem() {
    const totalMem = os.totalmem();
    const freeMem  = os.freemem();
    const usedMem  = totalMem - freeMem;
    const cpus     = os.cpus();
    const loadAvg  = os.loadavg();

    return {
      hostname: os.hostname(),
      platform: os.platform(),
      uptime:   Math.floor(os.uptime()),
      cpu: {
        model:    cpus[0]?.model ?? 'unknown',
        cores:    cpus.length,
        loadAvg1:  +(loadAvg[0].toFixed(2)),
        loadAvg5:  +(loadAvg[1].toFixed(2)),
        loadAvg15: +(loadAvg[2].toFixed(2)),
        usagePct: +(loadAvg[0] / cpus.length * 100).toFixed(1),
      },
      memory: {
        totalMb: Math.round(totalMem / 1024 / 1024),
        usedMb:  Math.round(usedMem  / 1024 / 1024),
        freeMb:  Math.round(freeMem  / 1024 / 1024),
        usagePct: +(usedMem / totalMem * 100).toFixed(1),
      },
      nodeMemory: {
        heapUsedMb:  Math.round(process.memoryUsage().heapUsed  / 1024 / 1024),
        heapTotalMb: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        rssMb:       Math.round(process.memoryUsage().rss       / 1024 / 1024),
      },
      ts: Date.now(),
    };
  }

  // ── GPU stats (query faster-whisper server có nvidia-smi) ─────────────────
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('gpu')
  @ApiOperation({ summary: 'GPU VRAM usage từ faster-whisper' })
  async getGpu() {
    const sttUrl = process.env.STT_OFFLINE_URL ?? 'http://localhost:9000';
    try {
      // Faster-whisper server expose /metrics endpoint
      const res = await axios.get(`${sttUrl}/metrics`, { timeout: 3000 });
      return { available: true, raw: res.data, source: 'faster-whisper/metrics' };
    } catch {
      // Fallback: parse từ health endpoint
      try {
        const h = await axios.get(`${sttUrl}/health`, { timeout: 3000 });
        return {
          available: true,
          data: h.data,
          source: 'faster-whisper/health',
          note: 'GPU details not available — install nvidia-ml-py on whisper server',
        };
      } catch {
        return { available: false, error: 'faster-whisper not reachable' };
      }
    }
  }

  // ── Services latency ping ──────────────────────────────────────────────────
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('latency')
  @ApiOperation({ summary: 'Ping latency tới từng service' })
  async getLatency() {
    const services = [
      { name: 'STT (faster-whisper)', url: `${process.env.STT_OFFLINE_URL ?? 'http://localhost:9000'}/health` },
      { name: 'TTS (piper)',           url: `${process.env.TTS_OFFLINE_URL ?? 'http://localhost:5500'}/health` },
      { name: 'LLM (ollama)',           url: `${process.env.LLM_OFFLINE_URL ?? 'http://localhost:11434'}/api/tags` },
      { name: 'Qdrant',                 url: `${process.env.QDRANT_URL ?? 'http://localhost:6333'}/collections` },
      { name: 'Redis',                  url: null },   // checked via session
    ];

    const results = await Promise.all(
      services.filter(s => s.url).map(async s => {
        const start = Date.now();
        try {
          await axios.get(s.url!, { timeout: 5000 });
          return { name: s.name, latencyMs: Date.now() - start, status: 'ok' };
        } catch {
          return { name: s.name, latencyMs: Date.now() - start, status: 'error' };
        }
      }),
    );

    return { services: results, ts: Date.now() };
  }
}
