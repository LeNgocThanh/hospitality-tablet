/**
 * scripts/test-cloud.ts
 * Chạy: npx ts-node -r tsconfig-paths/register scripts/test-cloud.ts
 *
 * Test Gemini LLM và Azure TTS riêng lẻ trước khi chạy full pipeline
 */
import 'reflect-metadata';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
dotenv.config();

async function testGemini() {
  console.log('\n─── Test Gemini LLM ───────────────────────────────────────');
  const apiKey = process.env.LLM_CLOUD_API_KEY;
  if (!apiKey) {
    console.log('⏭  Skipped — LLM_CLOUD_API_KEY not set');
    return;
  }

  const { GoogleGenerativeAI } = require('@google/generative-ai');
  const client = new GoogleGenerativeAI(apiKey);
  const model  = client.getGenerativeModel({ model: process.env.LLM_CLOUD_MODEL ?? 'gemini-1.5-flash' });

  const tests = [
    'Xin chào, bạn có thể giúp gì cho tôi?',
    'What are your check-in hours?',
  ];

  for (const q of tests) {
    const start  = Date.now();
    const result = await model.generateContent(q);
    const text   = result.response.text().trim();
    console.log(`✅ Q: "${q}"`);
    console.log(`   A: "${text.slice(0, 80)}..." (${Date.now() - start}ms)`);
  }
}

async function testAzureTts() {
  console.log('\n─── Test Azure TTS ────────────────────────────────────────');
  const apiKey = process.env.TTS_CLOUD_API_KEY;
  const region = process.env.TTS_CLOUD_REGION ?? 'southeastasia';

  if (!apiKey) {
    console.log('⏭  Skipped — TTS_CLOUD_API_KEY not set');
    return;
  }

  const sdk = require('microsoft-cognitiveservices-speech-sdk');

  const tests = [
    { text: 'Xin chào quý khách, tôi có thể giúp gì cho bạn?', voice: 'vi-VN-HoaiMyNeural', file: 'test-azure-vi.wav' },
    { text: 'Welcome to our hotel. How may I assist you today?',  voice: 'en-US-JennyNeural',  file: 'test-azure-en.wav' },
  ];

  for (const { text, voice, file } of tests) {
    const start       = Date.now();
    const speechConfig = sdk.SpeechConfig.fromSubscription(apiKey, region);
    speechConfig.speechSynthesisOutputFormat =
      sdk.SpeechSynthesisOutputFormat.Riff16Khz16BitMonoPcm;

    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN">
  <voice name="${voice}"><prosody rate="0%">${text}</prosody></voice>
</speak>`;

    await new Promise<void>((resolve, reject) => {
      const synth = new sdk.SpeechSynthesizer(speechConfig, null);
      synth.speakSsmlAsync(ssml, (r) => {
        synth.close();
        if (r.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
          fs.writeFileSync(file, Buffer.from(r.audioData));
          console.log(`✅ ${voice}: ${(r.audioData.byteLength / 1024).toFixed(1)}KB → ${file} (${Date.now() - start}ms)`);
          resolve();
        } else {
          reject(new Error(r.errorDetails));
        }
      }, reject);
    });
  }
}

async function main() {
  console.log('🧪 Testing cloud providers...');
  await testGemini().catch(e => console.error('❌ Gemini error:', e.message));
  await testAzureTts().catch(e => console.error('❌ Azure TTS error:', e.message));
  console.log('\n✨ Done\n');
}

main();
