# Live Translator

[![Release](https://github.com/vvhuy298/live-translator/actions/workflows/release.yml/badge.svg)](https://github.com/vvhuy298/live-translator/actions/workflows/release.yml)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933.svg)](.nvmrc)
[![Electron](https://img.shields.io/badge/Electron-41-47848F.svg)](package.json)

Live Translator is a local desktop/web app for realtime Japanese-to-Vietnamese subtitles using OpenAI Realtime Translate.

```text
System audio
  -> OpenAI gpt-realtime-translate
  -> Vietnamese live subtitles
  -> main window + overlay
```

## Features

- Realtime Japanese-to-Vietnamese subtitles.
- OpenAI Realtime Translate by default.
- System-audio capture for desktop use.
- Always-on-top subtitle overlay in Electron.
- Local SQLite history and Markdown export.
- Light/dark UI.
- Local-only backend defaults and masked API-key settings.

## Requirements

- Node.js `22.x`
- npm
- OpenAI API key
- macOS 13+ for packaged macOS system-audio capture

On macOS, system-audio capture requires Screen Recording permission for the app that runs the capture:

- development checks: Terminal or iTerm
- packaged app: Live Translator

## Quick Start

```bash
nvm use
npm ci
cp .env.example .env
npm run dev
```

Local URLs:

- Web UI: http://localhost:5173
- Backend API: http://localhost:3333

Minimum `.env`:

```env
OPENAI_API_KEY=your_api_key_here
TRANSCRIPTION_ENGINE=openai-realtime-translate
OPENAI_REALTIME_TRANSLATE_MODEL=gpt-realtime-translate
OPENAI_REALTIME_TRANSCRIPTION_MODEL=gpt-realtime-whisper
MEETING_SOURCE_LANGUAGE=ja
MEETING_TARGET_LANGUAGE=vi
PORT=3333
HOST=127.0.0.1
VITE_DEV_PORT=5173
```

`.env` has priority over persisted UI settings.

## Commands

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start backend + Vite web UI |
| `npm start` | Build and run production web app |
| `npm run electron:dev` | Run Electron in development |
| `npm run electron:build:mac` | Build unsigned macOS app |
| `npm run verify:source` | Public audit, build, smoke test, npm audit |
| `npm run verify:runtime` | OpenAI Realtime session probe |
| `npm run smoke:electron:mac` | Build and inspect unsigned macOS `.app` |
| `npm run smoke:ui-long-session` | Simulate a 30-minute meeting UI session without OpenAI |
| `npm run clean:artifacts` | Remove generated build/release artifacts |

## Build

Build the macOS app:

```bash
npm run electron:build:mac
```

Build outputs are written to `release/`. Release artifacts are generated locally and should not be committed.

GitHub Releases publish only installer artifacts:

- macOS Intel `.dmg`
- macOS Apple Silicon `.dmg`
- Windows installer `.exe`
- Windows portable `.exe`
- Ubuntu `.deb`

Unsigned macOS test launch:

```bash
xattr -dr com.apple.quarantine "release/mac-arm64/Live Translator.app"
open "release/mac-arm64/Live Translator.app"
```

## Verify Before Publishing

```bash
npm run clean:artifacts
npm run verify:source
npm run smoke:electron:mac
npm run verify:runtime
```

`verify:runtime` requires a real OpenAI API key.

## Security

- Do not commit `.env`, API keys, certificates, or release artifacts.
- API keys are stored locally and masked by the settings API.
- The backend is intended for local use and binds to `127.0.0.1` by default.
- Test endpoints are disabled by default.

Security reporting details are in [SECURITY.md](SECURITY.md).

## License

ISC. See [LICENSE](LICENSE).
