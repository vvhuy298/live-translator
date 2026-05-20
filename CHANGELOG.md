# Changelog

All notable changes to Live Translator are tracked here.

## 1.1.1 - 2026-05-20

### Added

- Public release documentation for `vvhuy298/live-translator`.
- GitHub Actions release workflow for macOS, Windows, and Linux artifacts.
- Public source audit and production verification scripts.
- OpenAI Realtime Translate as the production default for Japanese to Vietnamese live subtitles.
- Transparent app icon generation and Electron macOS package smoke checks.

### Changed

- Project branding standardized to Live Translator.
- Runtime env values take precedence over matching persisted UI settings.
- Production verification skips OS Screen Recording permission checks; `verify:audio` remains available as an explicit audio gate.

### Security

- Local-only server defaults and Socket.IO origin checks.
- Settings/API key masking in runtime smoke checks.
- Public audit for stale names, secret-like values, unsafe runtime patterns, and generated artifacts.
