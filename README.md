# TruBase Voice Demo

Minimal browser voice app on OpenAI **Realtime API** (`gpt-realtime-2` via WebRTC). The assistant roleplays as a **telecom expert** inside **TruBase** and simulates site/job lookups and notes—no live TruBase connection.

## Requirements

- OpenAI API key with Realtime access
- Modern browser (Chrome or Safari) with microphone
- HTTPS in production (or `localhost` for local dev)

## Secrets (Vercel)

Set in **Vercel → Project → Settings → Environment Variables**:

| Variable | Scope | Description |
|----------|--------|-------------|
| `OPENAI_API_KEY` | **Production** (required) | Server-only; used by `/api/session` only |
| `TN_API_KEY` | **Production** (for site lookup) | TruBase `tn-api-key` header; used by `/api/site-lookup` only |
| `OPENAI_SAFETY_IDENTIFIER` | Optional | Defaults to `trubase-voice-demo` |

Never commit keys. Never use a `NEXT_PUBLIC_` prefix for the API key.

## Local development (no Vercel CLI)

1. Copy env template:

   ```bash
   cp .env.example .env.local
   ```

2. Add to `.env.local`:

   - `OPENAI_API_KEY`
   - `TN_API_KEY` (TruBase agent API key for `siteLookup`)

3. Start the local server:

   ```bash
   npm run dev
   ```

4. Open **http://localhost:3000** in Chrome or Safari, click **Start**, grant mic access.

5. Optional smoke-test:

   ```bash
   curl -X POST http://localhost:3000/api/session -H "Content-Type: application/json" -d "{}"
   ```

   Expect JSON with `"value": "ek_..."`.

Uses plain Node (`dev-server.js`)—serves `public/` and `/api/session`. For Vercel-parity testing, use `npm run dev:vercel` instead.

## Deploy (Vercel Hobby)

1. Push this repo to GitHub (or similar).
2. Vercel dashboard → **Add New Project** → import repo.
3. Framework Preset: **Other** — leave build command empty.
4. Add `OPENAI_API_KEY` for **Production**, redeploy if needed.
5. Test at `https://<your-project>.vercel.app`.

WebRTC audio goes **browser → OpenAI**; Vercel only hosts static files and the token function.

## Sample voice commands

- "Look up site Cedar Ridge"
- "What's the status on job TB-1042?"
- "Add a note on TB-1042: permit delayed until Friday."

**Site lookup** uses the live TruBase stage API via the `siteLookup` voice tool (`POST /api/site-lookup` → `https://stage.trubase.com/api/agent/site-lookup`).

Mock job data for simulated flows lives in [`public/trubase-fixture.json`](public/trubase-fixture.json).

## Manual test checklist

### Latency

- [ ] Time-to-first-token feels conversational (subjectively &lt;~1s)
- [ ] No awkward dead air between turns
- [ ] Compare `low` vs `high` reasoning effort — is the latency cost worth the quality gain?

### Interruption handling

- [ ] Say "stop" mid-response → model halts promptly
- [ ] Talk over it with a new topic → it abandons the old answer and adapts
- [ ] "Give me the short version" mid-answer → it shortens

### Voice quality

- [ ] `marin`/`cedar` sound natural, not robotic
- [ ] Personality stays consistent across a long turn
- [ ] A/B against a legacy voice — is the new voice clearly better?

### Conversational ability

- [ ] Stays on topic across turns
- [ ] Asks useful follow-ups when planning
- [ ] Handles corrections ("no, I meant X") gracefully

### Context retention

- [ ] "My name is Mark." … later: "What's my name?"
- [ ] "I'm building a voice app." … later: "What am I working on?"

### TruBase simulated actions

- [ ] "Look up site Cedar Ridge" → consistent site details
- [ ] "Status on job TB-1042" → job linked to site, plausible status
- [ ] "Add a note on TB-1042: …" → confirms note and says saved to TruBase
- [ ] Later: "What did I add to TB-1042?" → recalls the note from context

### Instruction following / persona

- [ ] Switch to "project manager" preset → more schedule/blocker language
- [ ] Holds the persona over several turns
- [ ] Respects a "never do X" instruction

### Multi-turn reasoning

- [ ] Planning conversation across turns without losing the thread

### Stability

- [ ] 5-minute conversation with no disconnect
- [ ] Start/Stop/Start cycles cleanly
- [ ] Works in Chrome and Safari

## Architecture

- `POST /api/session` — mints ephemeral `ek_...` via `client_secrets` (real key stays on server)
- Browser — WebRTC + `oai-events` data channel to OpenAI
- SDP exchange: `POST https://api.openai.com/v1/realtime/calls` with ephemeral Bearer (GA WebRTC)
- Token field: `data.value` (not `data.client_secret.value`)

See [realtime-voice-demo-plan.md](realtime-voice-demo-plan.md) for full spec.
