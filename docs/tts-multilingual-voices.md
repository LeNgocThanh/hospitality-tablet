# TTS Multilingual Voices

The gateway can answer in `vi`, `en`, `zh`, `ja`, and `ko`, but offline audio depends on the voices installed in the Piper TTS service.

If a language voice is missing, the backend now still returns the text response and skips audio for that turn. The log will show:

```text
TTS skipped for lang=zh: ...
```

## Environment Variables

Configure these only when the matching voice model is installed in Piper:

```env
TTS_VOICE_VI=vi_VN-vais1000-medium
TTS_VOICE_EN=en_US-lessac-medium
TTS_VOICE_ZH=zh_CN-huayan-medium
TTS_VOICE_JA=ja_JP-kokoro-medium
TTS_VOICE_KO=ko_KR-kss-medium
```

## Known issue – Vietnamese voice mismatch (review 2026-12-18)

- The backend sends the voice name from `TTS_VOICE_VI`. The default is `vi_VN-vais1000-medium`, and `voice-bot-infra/.env` uses the same value.
- The Piper service (`voice-bot-infra/piper/server.py`, `download_voices.py`) defaults to and downloads only `vi_VN-vivos-medium`.
- If `vais1000` is not installed on the server, every Vietnamese TTS request fails and the turn has text but no audio.
- Fix: check which voice is installed on the VPS (open question Q6 in [review-summary-and-decisions.md](review-summary-and-decisions.md)), then make backend, infra `.env` and the download script use the same name.

Rollout priority: Vietnamese and English first; Chinese and Japanese next; Korean, French and German later. The plan is a `VOICE_ENABLED_LANGS=vi,en` switch. See [stt-tts-review-plan.md](stt-tts-review-plan.md).

For local development, leaving `TTS_VOICE_ZH`, `TTS_VOICE_JA`, or `TTS_VOICE_KO` unset is acceptable. The user still sees the bot text, but there may be no audio until the voice model is installed or cloud TTS fallback is enabled.
