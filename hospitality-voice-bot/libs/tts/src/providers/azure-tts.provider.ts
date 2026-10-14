import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import { TtsResult, SupportedLang } from '@app/shared';
import { ITtsProvider } from '../interfaces/tts-provider.interface';

// Azure Neural voice map â€” chá»n giá»ng tá»± nhiÃªn nháº¥t cho hospitality
const AZURE_VOICES: Record<string, string> = {
  vi: 'vi-VN-HoaiMyNeural',      // giá»ng ná»¯ miá»n Nam, tá»± nhiÃªn
  en: 'en-US-JennyNeural',       // giá»ng ná»¯ Má»¹, thÃ¢n thiá»‡n
  zh: 'zh-CN-XiaoxiaoNeural',    // giá»ng ná»¯ Trung Quá»‘c
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
};

@Injectable()
export class AzureTtsProvider implements ITtsProvider {
  readonly providerName = 'azure-cloud';
  private readonly logger = new Logger(AzureTtsProvider.name);
  private readonly apiKey: string;
  private readonly region: string;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('ai.tts.cloud.apiKey');
    this.region = this.config.get<string>('ai.tts.cloud.region');
  }

  async synthesize(text: string, lang: SupportedLang, speed = 1.0): Promise<TtsResult> {
    const start     = Date.now();
    const voiceName = AZURE_VOICES[lang] ?? AZURE_VOICES['en'];

    // Äiá»u chá»‰nh speed qua SSML rate
    const rate   = this._speedToRate(speed);
    const ssml   = this._buildSsml(text, voiceName, rate);

    const audioBuffer = await this._synthesize(ssml);
    const durationMs  = Date.now() - start;

    this.logger.debug(`Azure TTS: ${text.slice(0, 40)}... lang=${lang} voice=${voiceName} ${durationMs}ms`);

    return {
      audioB64:   audioBuffer.toString('base64'),
      format:     'wav',
      sampleRate: 16000,    // Azure default: 16kHz
      voice:      voiceName,
      provider:   'azure',
    };
  }

  async isAvailable(): Promise<boolean> {
    return !!(this.apiKey && this.region);
  }

  // â”€â”€â”€ Private â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private _synthesize(ssml: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const speechConfig = sdk.SpeechConfig.fromSubscription(this.apiKey, this.region);
      speechConfig.speechSynthesisOutputFormat =
        sdk.SpeechSynthesisOutputFormat.Riff16Khz16BitMonoPcm;  // WAV 16kHz

      const synthesizer = new sdk.SpeechSynthesizer(speechConfig, null);

      synthesizer.speakSsmlAsync(
        ssml,
        (result) => {
          synthesizer.close();
          if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
            resolve(Buffer.from(result.audioData));
          } else {
            reject(new Error(`Azure TTS failed: ${result.errorDetails}`));
          }
        },
        (err) => {
          synthesizer.close();
          reject(new Error(`Azure TTS error: ${err}`));
        },
      );
    });
  }

  private _buildSsml(text: string, voice: string, rate: string): string {
    // Escape XML special chars
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${this._xmlLangFromVoice(voice)}">
  <voice name="${voice}">
    <prosody rate="${rate}">${escaped}</prosody>
  </voice>
</speak>`;
  }

  private _speedToRate(speed: number): string {
    // Azure dÃ¹ng % relative: 0% = normal, +20% = 20% nhanh hÆ¡n
    if (speed === 1.0) return '0%';
    const pct = Math.round((speed - 1.0) * 100);
    return pct >= 0 ? `+${pct}%` : `${pct}%`;
  }

  private _xmlLangFromVoice(voice: string): string {
    const prefix = voice.split('-').slice(0, 2).join('-');
    return prefix || 'en-US';
  }
}

