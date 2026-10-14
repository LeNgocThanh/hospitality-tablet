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

For local development, leaving `TTS_VOICE_ZH`, `TTS_VOICE_JA`, or `TTS_VOICE_KO` unset is acceptable. The user still sees the bot text, but there may be no audio until the voice model is installed or cloud TTS fallback is enabled.
