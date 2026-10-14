/**
 * scripts/test-e2e-audio.ts
 * Chạy: npx ts-node -r tsconfig-paths/register scripts/test-e2e-audio.ts
 *
 * Test pipeline đầy đủ: WAV file → STT → RAG → LLM → TTS → audio output
 * Cần có file WAV test trong thư mục test-inputs/
 */
import * as fs from 'fs';
import * as path from 'path';
import * as http from 'http';
import * as https from 'https';

const GATEWAY_URL = process.env.GATEWAY_URL ?? 'http://localhost:3000';
const HOTEL_ID    = process.env.INGEST_HOTEL_ID ?? 'hotel-demo-01';
const IN_DIR      = path.join(__dirname, '..', 'test-inputs');
const OUT_DIR     = path.join(__dirname, '..', 'test-outputs');

[IN_DIR, OUT_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ─── Multipart form helper ────────────────────────────────────────────────────

function postMultipart(url: string, filePath: string, fields: Record<string, string>): Promise<any> {
  return new Promise((resolve, reject) => {
    const boundary = `----FormBoundary${Date.now()}`;
    const fileData = fs.readFileSync(filePath);
    const filename = path.basename(filePath);

    const parts: Buffer[] = [];

    // File field
    parts.push(Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: audio/wav\r\n\r\n`
    ));
    parts.push(fileData);
    parts.push(Buffer.from('\r\n'));

    // Text fields
    for (const [key, val] of Object.entries(fields)) {
      parts.push(Buffer.from(
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="${key}"\r\n\r\n` +
        `${val}\r\n`
      ));
    }

    parts.push(Buffer.from(`--${boundary}--\r\n`));
    const payload = Buffer.concat(parts);

    const parsed = new URL(url);
    const lib    = parsed.protocol === 'https:' ? https : http;

    const req = lib.request({
      hostname: parsed.hostname,
      port:     parsed.port || 80,
      path:     parsed.pathname,
      method:   'POST',
      headers:  {
        'Content-Type':   `multipart/form-data; boundary=${boundary}`,
        'Content-Length': payload.length,
      },
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error(`Invalid JSON: ${data.slice(0, 200)}`)); }
      });
    });

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// ─── Generate test WAV helper ─────────────────────────────────────────────────
// Tạo file WAV silence ngắn — chỉ dùng để test endpoint hoạt động
// Trong thực tế thay bằng file ghi âm thật

function generateSilenceWav(durationSec = 1): Buffer {
  const sampleRate   = 16000;
  const numSamples   = sampleRate * durationSec;
  const dataSize     = numSamples * 2; // 16-bit = 2 bytes/sample
  const buffer       = Buffer.alloc(44 + dataSize, 0);

  // WAV header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);         // chunk size
  buffer.writeUInt16LE(1, 20);          // PCM
  buffer.writeUInt16LE(1, 22);          // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32);          // block align
  buffer.writeUInt16LE(16, 34);         // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  return buffer;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n🎤 End-to-end audio test — ${GATEWAY_URL}\n`);

  // Tìm file WAV trong test-inputs/
  const wavFiles = fs.existsSync(IN_DIR)
    ? fs.readdirSync(IN_DIR).filter(f => f.endsWith('.wav') || f.endsWith('.mp3'))
    : [];

  if (wavFiles.length === 0) {
    console.log('⚠️  Không có file audio trong test-inputs/');
    console.log('   Tạo file silence để test endpoint...\n');

    // Tạo file test silence
    const silencePath = path.join(IN_DIR, 'silence-test.wav');
    fs.writeFileSync(silencePath, generateSilenceWav(1));
    wavFiles.push('silence-test.wav');
    console.log(`   Created: ${silencePath}`);
    console.log('   💡 Để test thật: copy file ghi âm .wav vào thư mục test-inputs/\n');
  }

  for (const wavFile of wavFiles.slice(0, 3)) { // max 3 files
    const filePath = path.join(IN_DIR, wavFile);
    const fileSize = (fs.statSync(filePath).size / 1024).toFixed(1);

    console.log(`\n🔊 Testing: ${wavFile} (${fileSize}KB)`);
    const start = Date.now();

    try {
      const response = await postMultipart(
        `${GATEWAY_URL}/v1/chat/audio`,
        filePath,
        { sessionId: `audio-test-${Date.now()}`, hotelId: HOTEL_ID },
      );

      if (response.text) {
        // Lưu audio response
        if (response.audioB64) {
          const outPath = path.join(OUT_DIR, `audio-response-${wavFile}`);
          fs.writeFileSync(outPath, Buffer.from(response.audioB64, 'base64'));
          console.log(`  ✅ STT → "${response.text.slice(0, 80)}"`);
          console.log(`  ✅ Lang detected: ${response.lang}`);
          console.log(`  ✅ Response: "${(response.text || '').slice(0, 80)}"`);
          console.log(`  🔊 Audio saved: test-outputs/audio-response-${wavFile}`);
        }

        const meta = response.meta ?? {};
        console.log(`  ⏱  STT: ${meta.sttDurationMs}ms | Total: ${meta.totalDurationMs}ms`);
      } else {
        console.log(`  ❌ Error: ${JSON.stringify(response).slice(0, 200)}`);
      }
    } catch (err) {
      console.log(`  ❌ ${err.message}`);
    }
  }

  console.log(`\n${'─'.repeat(58)}`);
  console.log('💡 Tips:');
  console.log('   - Copy file ghi âm .wav vào test-inputs/ để test STT thật');
  console.log('   - Audio response được lưu tại test-outputs/');
  console.log('   - Dùng VLC hoặc Windows Media Player để nghe\n');
}

main().catch(err => { console.error(err); process.exit(1); });
