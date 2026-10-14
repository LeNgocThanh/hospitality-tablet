/**
 * scripts/preflight.ts
 * Chạy: npx ts-node -r tsconfig-paths/register scripts/preflight.ts
 *
 * Kiểm tra tất cả services cần thiết trước khi start gateway
 */
import * as http from 'http';
import * as https from 'https';
import * as dotenv from 'dotenv';
dotenv.config();

function checkHttp(url: string, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const lib    = url.startsWith('https') ? https : http;
    const timer  = setTimeout(() => { req.destroy(); resolve(false); }, timeoutMs);
    const req    = lib.get(url, (res) => {
      clearTimeout(timer);
      resolve(res.statusCode! < 500);
    });
    req.on('error', () => { clearTimeout(timer); resolve(false); });
  });
}

async function checkOllamaModel(baseUrl: string, model: string): Promise<boolean> {
  return new Promise((resolve) => {
    const url    = `${baseUrl}/api/tags`;
    const parsed = new URL(url);
    const req    = http.get({ hostname: parsed.hostname, port: parsed.port, path: parsed.pathname }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json   = JSON.parse(data);
          const models = (json.models ?? []).map((m: any) => m.name as string);
          resolve(models.some((m: string) => m.startsWith(model.split(':')[0])));
        } catch { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    setTimeout(() => { req.destroy(); resolve(false); }, 5000);
  });
}

async function main() {
  const STT_URL    = process.env.STT_OFFLINE_URL   ?? 'http://localhost:9000';
  const TTS_URL    = process.env.TTS_OFFLINE_URL   ?? 'http://localhost:5500';
  const OLLAMA_URL = process.env.LLM_OFFLINE_URL   ?? 'http://localhost:11434';
  const QDRANT_URL = process.env.QDRANT_URL         ?? 'http://localhost:6333';
  const LLM_MODEL  = process.env.LLM_MODEL          ?? 'qwen2.5:7b';
  const EMBED_MODEL = process.env.EMBED_MODEL       ?? 'bge-m3';

  console.log('\n🔍 Pre-flight check\n');

  const checks = [
    {
      name:    'faster-whisper (STT)',
      ok:      await checkHttp(`${STT_URL}/health`),
      url:     STT_URL,
      fix:     'docker start faster-whisper',
    },
    {
      name:    'Piper TTS',
      ok:      await checkHttp(`${TTS_URL}/health`),
      url:     TTS_URL,
      fix:     'docker start piper-tts',
    },
    {
      name:    'Ollama',
      ok:      await checkHttp(`${OLLAMA_URL}/api/tags`),
      url:     OLLAMA_URL,
      fix:     'ollama serve  (hoặc docker start ollama)',
    },
    {
      name:    `Ollama model: ${LLM_MODEL}`,
      ok:      await checkOllamaModel(OLLAMA_URL, LLM_MODEL),
      url:     '',
      fix:     `ollama pull ${LLM_MODEL}`,
    },
    {
      name:    `Ollama embed: ${EMBED_MODEL}`,
      ok:      await checkOllamaModel(OLLAMA_URL, EMBED_MODEL),
      url:     '',
      fix:     `ollama pull ${EMBED_MODEL}`,
    },
    {
      name:    'Qdrant',
      ok:      await checkHttp(`${QDRANT_URL}/collections`),
      url:     QDRANT_URL,
      fix:     'docker start qdrant',
    },
  ];

  let allOk = true;
  for (const c of checks) {
    const icon = c.ok ? '✅' : '❌';
    console.log(`  ${icon} ${c.name}${c.url ? ` — ${c.url}` : ''}`);
    if (!c.ok) {
      console.log(`     Fix: ${c.fix}`);
      allOk = false;
    }
  }

  // Cloud keys (optional)
  console.log('\n  Optional cloud providers:');
  const geminiKey = process.env.LLM_CLOUD_API_KEY;
  const azureKey  = process.env.TTS_CLOUD_API_KEY;
  console.log(`  ${geminiKey ? '✅' : '⬜'} Gemini API key ${geminiKey ? '(set)' : '(not set — offline only)'}`);
  console.log(`  ${azureKey  ? '✅' : '⬜'} Azure TTS key  ${azureKey  ? '(set)' : '(not set — offline only)'}`);

  console.log('');
  if (allOk) {
    console.log('✨ All services ready! Start gateway:');
    console.log('   pnpm start:dev\n');
  } else {
    console.log('⚠️  Fix the issues above then run again.\n');
    process.exit(1);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
