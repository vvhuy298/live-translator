# Live Translator

[![Release](https://github.com/vvhuy298/live-translator/actions/workflows/release.yml/badge.svg)](https://github.com/vvhuy298/live-translator/actions/workflows/release.yml)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933.svg)](.nvmrc)
[![Electron](https://img.shields.io/badge/Electron-41-47848F.svg)](package.json)
[![OpenAI Realtime](https://img.shields.io/badge/OpenAI-Realtime-111111.svg)](https://platform.openai.com/docs/guides/realtime)

Live Translator is a local real-time subtitle app for translating Japanese audio into Vietnamese with an OpenAI API key.

The default workflow is focused on low-latency game, call, and stream subtitles:

```text
System audio / microphone
  -> PCM audio chunks
  -> OpenAI gpt-realtime-translate
  -> Vietnamese live subtitles
  -> main window or always-on-top overlay
```

It runs as a browser app during development and as a packaged Electron desktop app for release builds.

## What It Does

| Area | Details |
|------|---------|
| Primary use case | Japanese audio to Vietnamese subtitles |
| Default engine | OpenAI Realtime Translate |
| Default model | `gpt-realtime-translate` |
| Transcription helper | `gpt-realtime-whisper` |
| Audio source | System audio, microphone, or both |
| Desktop overlay | Transparent always-on-top Electron overlay |
| History | Local SQLite session history and Markdown export |
| Privacy model | Local app, local storage, direct connection to configured providers |

Soniox and Local Whisper remain available as optional engines from Settings, but the production default is OpenAI Realtime Translate.

## Features

- Real-time partial and final subtitles.
- System-audio capture without a virtual audio driver on macOS and Windows.
- Vietnamese UI and English UI.
- Overlay controls for a desktop subtitle window.
- Session history, speaker aliases, and Markdown export.
- Runtime env precedence so `.env` can override old persisted UI settings.
- Local-only backend defaults: `HOST=127.0.0.1`, local Socket.IO origin checks, disabled test endpoints by default.
- Public source audit for stale project names, secret-like values, unsafe runtime patterns, and leftover build artifacts.

## Requirements

| Requirement | Version / note |
|-------------|----------------|
| Node.js | `22.x` recommended; minimum `>=20.19.0` |
| npm | Uses `package-lock.json`; use `npm ci` for clean installs |
| OpenAI API key | Required for the default realtime translation path |
| macOS system audio | macOS 13+ and Screen Recording permission |
| Windows system audio | WASAPI loopback; no special OS permission |
| Linux system audio | PulseAudio or PipeWire monitor source via ffmpeg |

Local Whisper and diarization need Python 3.10-3.12 and extra model downloads. They are optional for the OpenAI flow.

## Quick Start

```bash
nvm use
npm ci
cp .env.example .env
npm run dev
```

Default local URLs:

- Frontend: http://localhost:5173
- Backend: http://localhost:3333

Minimum `.env` for the intended OpenAI workflow:

```env
OPENAI_API_KEY=your_api_key_here
TRANSCRIPTION_ENGINE=openai-realtime-translate
OPENAI_REALTIME_TRANSLATE_MODEL=gpt-realtime-translate
OPENAI_REALTIME_TRANSCRIPTION_MODEL=gpt-realtime-whisper
MEETING_SOURCE_LANGUAGE=ja
MEETING_TARGET_LANGUAGE=vi
PORT=3333
HOST=127.0.0.1
```

Electron dev mode:

```bash
npm run electron:dev
```

Production web mode:

```bash
npm start
```

If `PORT` changes, restart both the backend and Vite dev server. In dev mode, Vite derives the backend target from `PORT` unless `VITE_BACKEND_URL` is explicitly set.

## Runtime Configuration

`.env` values override matching persisted UI settings. This is intentional so a stale local settings file cannot switch the runtime away from the configured OpenAI path.

Important defaults:

| Env | Default | Purpose |
|-----|---------|---------|
| `TRANSCRIPTION_ENGINE` | `openai-realtime-translate` | Runtime engine |
| `OPENAI_REALTIME_TRANSLATE_MODEL` | `gpt-realtime-translate` | Realtime translation model |
| `OPENAI_REALTIME_TRANSCRIPTION_MODEL` | `gpt-realtime-whisper` | Input transcription model |
| `MEETING_SOURCE_LANGUAGE` | `ja` | Source language |
| `MEETING_TARGET_LANGUAGE` | `vi` | Subtitle language |
| `MEETING_AUDIO_SAMPLE_RATE` | `24000` | Audio sample rate for OpenAI flow |
| `MEETING_AUDIO_CHUNK_MS` | `40` | Audio chunk size for low-latency streaming |
| `PORT` | `3333` | Backend port |
| `HOST` | `127.0.0.1` | Backend bind host |
| `VITE_DEV_PORT` | `5173` | Frontend dev port |

Optional providers:

| Env | Purpose |
|-----|---------|
| `SONIOX_API_KEY` | Soniox cloud engine |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | Optional local translation for non-OpenAI flows |
| `LIBRETRANSLATE_URL` | Optional LibreTranslate backend |

## Audio Capture

Native system-audio capture is bundled for macOS and Windows.

| Platform | Capture path | Note |
|----------|--------------|------|
| macOS | ScreenCaptureKit via `audiocap-bin/mac/audiocap` | Requires Screen Recording permission for Live Translator |
| Windows | WASAPI loopback via `audiocap-bin/win/audiocap.exe` | No special OS permission |
| Linux | ffmpeg with PulseAudio/PipeWire monitor source | Install ffmpeg and select a monitor source |

Check system audio manually:

```bash
npm run verify:audio
```

On macOS, CLI audio checks run under Terminal or iTerm, so Screen Recording permission must be granted to that terminal app. Packaged Electron builds require permission for Live Translator itself.

Rebuild capture binaries only if you changed native capture code:

```bash
npm run setup:audiocap
```

## Build

Build the current platform:

```bash
npm run electron:build
```

Platform-specific builds:

```bash
npm run electron:build:mac
npm run electron:build:win
npm run electron:build:linux
```

Release output is written to `release/`.

Expected packaged artifacts:

| Platform | Artifacts |
|----------|-----------|
| macOS | `.dmg`, `.zip`, update metadata |
| Windows | installer `.exe`, portable `.exe`, update metadata |
| Linux | `.AppImage`, `.deb`, update metadata |

Build flow:

1. `npm run icons` regenerates transparent app icons from `build/icon-source.svg`.
2. `npm run build` builds the Vite frontend into `dist/`.
3. `npm run native:electron` rebuilds `better-sqlite3` for Electron.
4. `npm run setup:ffmpeg` prepares packaged ffmpeg on macOS and Windows.
5. `electron-builder` packages into `release/`.

## Verification

Run the production source/runtime gate before publishing:

```bash
npm run verify:production
```

What it checks:

- public source audit
- Vite production build
- production smoke test with temp app data and a fake OpenAI key
- dependency audit at moderate level
- OpenAI Realtime session probe using the configured `.env` key

macOS package smoke:

```bash
npm run verify:production:mac
```

Optional system-audio check:

```bash
npm run verify:audio
```

`verify:audio` is separate because macOS CLI checks require Screen Recording permission for Terminal or iTerm. The packaged app has its own Live Translator permission entry.

Clean generated local artifacts before preparing a fresh public repo:

```bash
npm run clean:artifacts
```

Useful scripts:

| Command | Purpose |
|---------|---------|
| `npm run audit:public` | Scan public source/docs/config for stale names, secrets, unsafe runtime patterns, and generated artifacts |
| `npm run doctor:runtime` | Check a currently running local app without printing secrets |
| `npm run probe:openai` | Create and update an OpenAI Realtime session without streaming audio |
| `npm run smoke:production` | Local production smoke with temp app data and a fake OpenAI key |
| `npm run smoke:electron:mac` | Build and inspect an unsigned macOS `.app` in `release-audit/` |
| `npm run native:node` | Rebuild `better-sqlite3` for Node.js after Electron packaging |
| `npm run native:electron` | Rebuild `better-sqlite3` for Electron before packaging |

## Troubleshooting

### `better-sqlite3` ABI mismatch

If web mode fails after an Electron build with a `NODE_MODULE_VERSION` error, restore the Node.js native module:

```bash
npm run native:node
```

If Electron packaging fails with a native module mismatch, rebuild for Electron:

```bash
npm run native:electron
```

### macOS blocks unsigned local builds

Unsigned local builds are usable for personal testing. Build and clear quarantine:

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npm run electron:build:mac
xattr -dr com.apple.quarantine "release/mac-arm64/Live Translator.app"
open "release/mac-arm64/Live Translator.app"
```

### ffmpeg not found

Run install/build setup again:

```bash
npm ci
npm run setup:ffmpeg
```

Linux users should also install system ffmpeg through the OS package manager.

## Release

This repository includes a GitHub Actions release workflow at [.github/workflows/release.yml](.github/workflows/release.yml).

Local preflight:

```bash
npm run verify:production
npm run verify:production:mac
npm run clean:artifacts
```

Fresh GitHub push:

```bash
git init
git branch -M main
git remote add origin git@github.com:vvhuy298/live-translator.git
git add .
git commit -m "Initial public release"
git push -u origin main
```

Release tag:

```bash
git tag v1.2.1
git push origin v1.2.1
```

The tag triggers release builds for macOS, Windows, and Linux. If macOS signing secrets are missing, the workflow builds an unsigned macOS artifact for testing and shows a warning instead of failing. Signed/notarized public macOS releases require these repository secrets:

| Secret | Purpose |
|--------|---------|
| `MAC_CERT_P12` | Developer ID Application certificate exported for electron-builder |
| `MAC_CERT_PASSWORD` | Certificate password |
| `APPLE_ID` | Apple ID used for notarization |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for notarization |
| `APPLE_TEAM_ID` | Apple Developer Team ID |

## Privacy And Security

- The app has no relay server owned by this repo.
- Audio is sent directly to the provider you configure.
- API keys are stored locally and masked by settings APIs.
- Runtime data is stored under the app data directory, including logs and SQLite history.
- The backend is designed for local use and binds to `127.0.0.1` by default.

Do not commit `.env`, API keys, certificates, or generated release artifacts.

Security reporting details are in [SECURITY.md](SECURITY.md).

## Documentation

| File | Purpose |
|------|---------|
| [SECURITY.md](SECURITY.md) | Security scope and vulnerability reporting |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contribution and local verification rules |
| [CHANGELOG.md](CHANGELOG.md) | Release history |

## Limitations

- OpenAI Realtime Translate requires network access and a valid OpenAI API key.
- Context presets and custom glossary prompts are not applied to the `gpt-realtime-translate` session.
- macOS system-audio capture requires Screen Recording permission.
- Unsigned local macOS builds are useful for testing, but public macOS releases should be signed and notarized.
- Linux system-audio quality depends on the selected PulseAudio or PipeWire monitor source.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite 8, Tailwind CSS v4, lucide-react, Socket.IO Client |
| Backend | Node.js, Express 5, Socket.IO |
| Desktop | Electron 41, electron-builder |
| Storage | SQLite via better-sqlite3 |
| System audio | ScreenCaptureKit, WASAPI loopback, ffmpeg/PulseAudio |
| Cloud translation | OpenAI Realtime Translate, Soniox |
| Optional local STT | faster-whisper |
| Optional diarization | pyannote-audio |

## License

ISC. See [LICENSE](LICENSE).
