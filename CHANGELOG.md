# Changelog

All notable changes to Live Translator are tracked here.

## 1.1.2 - 2026-05-20

### Added

- Public release documentation for `vvhuy298/live-translator`.
- GitHub Actions release workflow for macOS, Windows, and Linux artifacts.
- Public source audit and production verification scripts.
- OpenAI Realtime Translate as the production default for Japanese to Vietnamese live subtitles.
- Transparent app icon generation and Electron macOS package smoke checks.
- Pattern E full-width interface with light and dark themes.
- Overlay customization remains available from the reorganized settings screen.

### Changed

- Project branding standardized to Live Translator.
- Runtime env values take precedence over matching persisted UI settings.
- Production verification skips OS Screen Recording permission checks; `verify:audio` remains available as an explicit audio gate.
- Settings are focused on the OpenAI Realtime Translate workflow.
- Original transcript text is larger for easier reading.

### Fixed

- Markdown export now downloads reliably from the web UI.
- Sidebar header controls no longer show duplicate close/menu icons.
- Dev server port conflicts are reported cleanly.
- Header now shows the current app version.
- Stop now opens the finalized session with the full transcript.
- Pause now blocks buffered partial/final transcript output while paused.

### Security

- Local-only server defaults and Socket.IO origin checks.
- Settings/API key masking in runtime smoke checks.
- Public audit for stale names, secret-like values, unsafe runtime patterns, and generated artifacts.
- Release workflow uploads app installers only; generated update metadata stays out of GitHub Releases.
