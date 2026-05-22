# Changelog

All notable changes to Live Translator are tracked here.

## 1.1.2 - 2026-05-20

### Added

- New full-width desktop/web interface with light and dark themes.
- Current app version is shown in the footer.
- Reorganized settings for the OpenAI Realtime Translate workflow.
- Overlay customization remains available from Settings.
- Public documentation, release workflow, source audit, and production smoke checks.
- 30-minute long-session UI smoke test that simulates incremental OpenAI-style partial text without calling OpenAI.

### Changed

- Project branding, app name, bundle name, and icons are standardized to Live Translator.
- OpenAI Realtime Translate is the default Japanese-to-Vietnamese subtitle engine.
- Environment variables take priority over persisted UI settings.
- Original transcript text is larger for easier reading.
- macOS release builds are unsigned by design and verified by package smoke checks.

### Fixed

- Markdown export now downloads reliably from the web UI.
- Sidebar header controls no longer show duplicate close/menu icons.
- Dev server port conflicts are reported cleanly.
- Footer now shows the current app version without adding a separate visual band.
- Stop now opens the finalized session with the full transcript.
- Pause now blocks buffered partial/final transcript output while paused.
- Long live sessions keep the transcript pinned to the newest text while listening.
- Overlay output now follows the main app order: original text, then translated text.
- Markdown export now uses the same original-then-translation transcript structure.
- OpenAI Realtime Translate now handles additional input transcription event shapes so original text is preserved more reliably in long sessions.

### Security

- Backend defaults to local-only access.
- Socket.IO rejects non-local browser origins.
- Settings API masks OpenAI API keys.
- Public audit checks for stale branding, secret-like values, unsafe runtime patterns, and generated artifacts.
- GitHub Releases upload only macOS DMG, Windows EXE, and Ubuntu DEB installers; generated update metadata stays out of release assets.
