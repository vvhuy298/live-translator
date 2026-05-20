# Contributing

Live Translator is optimized for a local OpenAI Realtime subtitle workflow. Keep changes small, testable, and aligned with that path first.

## Setup

```bash
nvm use
npm ci
cp .env.example .env
npm run dev
```

Add your own OpenAI API key to `.env` for runtime checks. Never commit `.env`.

## Development Rules

- Keep diffs focused.
- Do not hardcode local paths, API keys, ports, or provider credentials.
- Prefer existing settings/env plumbing over new global state.
- Keep the OpenAI Realtime Translate path working before changing adjacent runtime code.
- Do not add dependencies unless the change cannot be done cleanly with the current stack.
- Update docs when setup, env, build, release, or user-visible behavior changes.

## Verification

Run the focused command for your change, then the production gate before opening a PR:

```bash
npm run verify:production
```

For macOS packaging changes:

```bash
npm run verify:production:mac
```

For actual system-audio capture changes:

```bash
npm run verify:audio
```

`verify:audio` may require Screen Recording permission on macOS.

## Pull Requests

Include:

- What changed.
- Why it changed.
- Commands run and key output.
- Any manual checks performed.
- Any known limitations or follow-up work.

## Security

Do not open a public issue for secrets, local privilege escalation, path traversal, remote code execution, or API key leakage. Use the process in [SECURITY.md](SECURITY.md).
