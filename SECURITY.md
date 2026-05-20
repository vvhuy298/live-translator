# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| Latest  | Yes       |

## Scope

Live Translator runs **locally on your machine**. The Express server binds to `127.0.0.1` by default and is not intended to be exposed to the internet.

Socket.IO accepts browser origins only from local hosts (`localhost`, `127.0.0.1`, `::1`) so arbitrary public websites cannot open a realtime control socket to a running local app.

Production smoke checks can be run locally with:

```bash
npm run smoke:production
```

The smoke check uses temporary app data and a fake OpenAI key, and verifies secret masking, env precedence, disabled test endpoints, local-only Socket.IO origins, and bounded session API inputs.

**In scope:**
- Local privilege escalation or file system access beyond `~/.live-translator/` and `~/.cache/whisper/`
- API key exposure or leakage
- Arbitrary code execution via crafted audio input or malformed API responses
- Path traversal in model management endpoints

**Out of scope:**
- Attacks requiring physical access to the machine
- Issues in third-party services (OpenAI, Soniox) that are outside this codebase

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report via GitHub private vulnerability disclosure:
**GitHub -> Security -> Report a Vulnerability**

Include:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (optional)

Response target: within 7 days.
