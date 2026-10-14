/**
 * scripts/test-e2e.ts
 * Chạy: npx ts-node -r tsconfig-paths/register scripts/test-e2e.ts
 *
 * Test end-to-end: text chat → LLM+RAG → TTS → audio output
 * Không cần audio input — dùng text mode để test nhanh
 */
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as http from 'http';

const GATEWAY_URL = process.env.GATEWAY_URL ?? 'http://localhost:3000';
const HOTEL_ID    = process.env.INGEST_HOTEL_ID ?? 'hotel-demo-01';
const OUT_DIR     = path.join(__dirname, '..', 'test-outputs');

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

// ─── HTTP helper ──────────────────────────────────────────────────────────────

function post(url: string, body: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const parsed  = new URL(url);
    const lib     = parsed.protocol === 'https:' ? https : http;

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port:     parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path:     parsed.pathname,
        method:   'POST',
        headers:  {
          'Content-Type':   'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try { resolve(JSON.parse(data)); }
          catch { reject(new Error(`Invalid JSON: ${data.slice(0, 200)}`)); }
        });
      },
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function get(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Invalid JSON: ${data.slice(0, 200)}`)); }
      });
    }).on('error', reject);
  });
}

// ─── Test cases ───────────────────────────────────────────────────────────────

const TEST_CASES = [
  // Tiếng Việt - menu
  {
    id:   'vi-menu',
    text: 'Nhà hàng có món phở không? Giá bao nhiêu?',
    lang: 'vi',
    desc: 'Menu query VI',
  },
  // Tiếng Việt - policy
  {
    id:   'vi-policy',
    text: 'Check-in lúc mấy giờ? Tôi có thể nhận phòng sớm không?',
    lang: 'vi',
    desc: 'Policy query VI',
  },
  // Tiếng Việt - FAQ
  {
    id:   'vi-faq',
    text: 'WiFi ở đây có nhanh không? Mật khẩu là gì?',
    lang: 'vi',
    desc: 'FAQ query VI',
  },
  // Tiếng Anh - policy
  {
    id:   'en-policy',
    text: 'What is your cancellation policy?',
    lang: 'en',
    desc: 'Policy query EN',
  },
  // Tiếng Anh - menu
  {
    id:   'en-menu',
    text: 'Do you have vegetarian food? What do you recommend?',
    lang: 'en',
    desc: 'Menu query EN',
  },
  // Multi-turn: session context
  {
    id:        'vi-followup',
    text:      'Còn phòng Suite thì sao?',
    lang:      'vi',
    sessionId: 'session-multiturns',   // dùng chung session với câu tiếp
    desc:      'Multi-turn: follow-up',
  },
  {
    id:        'vi-followup-2',
    text:      'Giá đó có bao gồm bữa sáng không?',
    lang:      'vi',
    sessionId: 'session-multiturns',   // cùng session
    desc:      'Multi-turn: tiếp theo',
  },
];

// ─── Runner ───────────────────────────────────────────────────────────────────

async function runHealthCheck() {
  console.log('\n─── Health Check ──────────────────────────────────────────');
  const health = await get(`${GATEWAY_URL}/v1/health`);

  const checks = [
    { name: 'STT',   ok: health.stt?.available },
    { name: 'TTS',   ok: health.tts?.available },
    { name: 'LLM',   ok: health.llm?.available },
    { name: 'Qdrant', ok: health.rag?.qdrant },
    { name: 'Ollama', ok: health.rag?.ollama },
  ];

  checks.forEach(c => {
    const icon = c.ok ? '✅' : '❌';
    console.log(`  ${icon} ${c.name}`);
  });

  const allOk = checks.every(c => c.ok);
  if (!allOk) {
    console.log('\n⚠️  Some services unavailable — tests may fail');
  }
  return health;
}

async function runTextChat(tc: typeof TEST_CASES[0], sessionId: string) {
  const start    = Date.now();
  const response = await post(`${GATEWAY_URL}/v1/chat`, {
    text:          tc.text,
    sessionId:     tc.sessionId ?? sessionId,
    hotelId:       HOTEL_ID,
    preferredLang: tc.lang,
  });

  const elapsed = Date.now() - start;

  if (response.text) {
    // Lưu audio ra file để nghe thử
    if (response.audioB64) {
      const wavPath = path.join(OUT_DIR, `${tc.id}.wav`);
      fs.writeFileSync(wavPath, Buffer.from(response.audioB64, 'base64'));
    }

    const meta = response.meta ?? {};
    console.log(`\n✅ [${tc.lang}] ${tc.desc}`);
    console.log(`   Q: "${tc.text}"`);
    console.log(`   A: "${response.text.slice(0, 120)}${response.text.length > 120 ? '...' : ''}"`);
    console.log(`   RAG: ${meta.usedRag ? `✓ ${meta.ragChunks} chunks` : '✗ no context'} | LLM: ${meta.llmProvider} | Total: ${meta.totalDurationMs}ms`);
    if (response.audioB64) {
      console.log(`   🔊 Audio: test-outputs/${tc.id}.wav (${(response.audioB64.length * 3 / 4 / 1024).toFixed(1)}KB)`);
    }
    return true;
  } else {
    console.log(`\n❌ [${tc.lang}] ${tc.desc}`);
    console.log(`   Error: ${JSON.stringify(response).slice(0, 200)}`);
    return false;
  }
}

async function main() {
  console.log(`\n🏨 End-to-end test — ${GATEWAY_URL}`);
  console.log(`   Hotel: ${HOTEL_ID}`);
  console.log(`   Output: ${OUT_DIR}\n`);

  // 1. Health check
  try {
    await runHealthCheck();
  } catch (err) {
    console.error(`\n❌ Cannot reach gateway: ${err.message}`);
    console.error(`   Make sure gateway is running: pnpm start:dev`);
    process.exit(1);
  }

  // 2. Text chat tests
  console.log('\n─── Text Chat Tests ───────────────────────────────────────');
  let passed = 0;
  const sessionId = `test-session-${Date.now()}`;

  for (const tc of TEST_CASES) {
    try {
      const ok = await runTextChat(tc, sessionId);
      if (ok) passed++;
    } catch (err) {
      console.log(`\n❌ ${tc.desc}: ${err.message}`);
    }
  }

  // 3. Summary
  console.log(`\n${'─'.repeat(58)}`);
  console.log(`✨ Results: ${passed}/${TEST_CASES.length} passed`);
  console.log(`   Audio files saved to: ${OUT_DIR}/`);
  console.log(`   Play: Windows Media Player, VLC, or any WAV player\n`);
}

main().catch(err => { console.error(err); process.exit(1); });
