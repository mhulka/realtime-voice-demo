# Realtime Voice Demo — Build Plan (Cursor)

> Hand this file to Cursor as the project spec. It is structured as: decisions → repo layout → backend → frontend → session config → ordered build tasks → test checklist → done criteria. Follow tasks top to bottom.

## Purpose

A minimal browser voice app on OpenAI's Realtime API, used to evaluate whether realtime speech-to-speech is good enough for a **TruBase** voice copilot. TruBase is construction project management software for telecom builds. The assistant **pretends** to be a telecom expert inside TruBase—it can simulate looking up **sites**, **jobs**, and **adding notes**, but there is no database, no TruBase API, and no real writes. The artifact under test is the *conversation experience*, not the code.

---

## Key decisions (read before writing code)

- **Model: `gpt-realtime-2`.** Released May 7, 2026; GPT‑5‑class reasoning, 128K context, speech‑to‑speech. This replaces the older `gpt-4o-realtime-preview` line. Do not use a `-preview` model string.
- **Transport: WebRTC, not WebSocket.** For a browser the WebRTC path handles mic capture, echo handling, and Opus audio over the media tracks for you. WebSocket forces you to manage raw PCM frames — avoid it here.
- **Token endpoint: `POST https://api.openai.com/v1/realtime/client_secrets`.** This is the GA endpoint. **Do NOT use `/v1/realtime/sessions`** — that was the beta interface and was removed on May 12, 2026. Any snippet you find referencing `sessions` is stale.
- **Ephemeral token, not the real key.** The browser never sees `OPENAI_API_KEY`. The server mints a short‑lived `ek_...` token (≈60s TTL) and returns only that. Mint it on each Start click, immediately before connecting.
- **Voice: start with `marin` or `cedar`.** These are the new natural-sounding voices and are the most honest test of voice quality. Keep the voice swappable in config so you can A/B against a legacy voice (`alloy`, `verse`, etc.).
- **Reasoning effort: default `low`.** `gpt-realtime-2` exposes `minimal | low | medium | high | xhigh`. Higher effort = better reasoning but more latency, which is the core tradeoff your latency eval is measuring. Expose this as a UI toggle so the tester can feel the difference.
- **Hosting: Vercel Hobby (personal account).** One serverless function for the token, static frontend in `public/`. WebRTC/audio goes browser → OpenAI, so Hobby limits are not consumed by the voice session itself. No Team/Pro features required for this eval.

---

## Repo layout

```
realtime-voice-demo/
├─ api/
│  └─ session.js          # Vercel serverless fn: mints ephemeral token
├─ public/
│  ├─ index.html              # UI: TruBase branding, buttons, status, transcript, event log
│  ├─ app.js                  # WebRTC, events, inject trubase-fixture into instructions
│  ├─ trubase-fixture.json    # Mock sites/jobs for consistent pretend lookups
│  └─ styles.css              # minimal styling
├─ .env.local             # OPENAI_API_KEY=...  (gitignored)
├─ .gitignore
├─ vercel.json            # optional: pin function runtime/region
└─ README.md              # local dev, Hobby deploy, test script
```

---

## Vercel Hobby deploy

1. **Import** the repo on your Hobby account (Framework Preset: **Other**, no build command).
2. **Env var:** `OPENAI_API_KEY` in Project → Settings → Environment Variables, scope **Production** (Preview optional).
3. **Local:** `.env.local` + `vercel dev`, or `vercel env pull` after linking the project.
4. **Smoke test:** `POST https://<project>.vercel.app/api/session` returns `ek_...`; then full voice test on the same origin (HTTPS required for mic).
5. **Costs:** Vercel Hobby covers hosting; OpenAI Realtime usage bills to your OpenAI account separately.

The token function is a short `client_secrets` proxy—well within Hobby’s 10s function limit. Long conversations do not hit Vercel serverless duration.

---

## Backend — `api/session.js`

A single function that mints an ephemeral token. The real API key stays server-side.

Responsibilities:
1. Reject non-`POST`.
2. `POST` to `https://api.openai.com/v1/realtime/client_secrets` with `Authorization: Bearer ${OPENAI_API_KEY}`.
3. Attach baseline session config to the secret (model, voice, instructions, turn detection). Anything set here applies to the session; the client can still override via `session.update` later.
4. Set the `OpenAI-Safety-Identifier` header on this server-side request — it binds to the ephemeral token so the browser doesn't have to send it.
5. Return the JSON to the browser.

Request body shape (baseline config attached to the token):

```json
{
  "session": {
    "type": "realtime",
    "model": "gpt-realtime-2",
    "instructions": "You are the TruBase voice assistant—an expert in telecom construction and TruBase project management. You help with sites, jobs, crews, permits, and notes. This demo has NO live TruBase connection. When asked to look up a site or job or add a note, SIMULATE it: say you are checking TruBase, then give plausible details from TRUBASE_FIXTURE when names/IDs match; otherwise invent stable data for the session. Confirm notes back and say they were saved to TruBase. Keep answers short and spoken unless asked for detail. TRUBASE_FIXTURE: <injected from trubase-fixture.json at runtime>",
    "audio": {
      "output": { "voice": "marin" }
    }
  }
}
```

**Response shape gotcha (this is where people lose an hour):** the GA `client_secrets` endpoint returns the token at the top level — roughly `{ "value": "ek_...", "expires_at": ... , "session": {...} }`. The *old beta* returned it nested as `client_secret.value`. So read **`data.value`**, not `data.client_secret.value`. If connection fails with a 401, log the full response and confirm which field actually holds the `ek_...` string before doing anything else.

Return only what the client needs: the `value` (and optionally `expires_at` so the client can warn on staleness).

---

## Frontend — connection flow (`public/app.js`)

On **Start**:
1. `fetch('/api/session', { method: 'POST' })` → read `ek_...` from `data.value`.
2. `const pc = new RTCPeerConnection()`.
3. Create an `<audio autoplay>` element; `pc.ontrack = e => audioEl.srcObject = e.streams[0]`. (Autoplay is allowed because Start is a user gesture — do not try to connect on page load.)
4. `getUserMedia({ audio: true })`, then `pc.addTrack(stream.getTracks()[0])`.
5. `const dc = pc.createDataChannel('oai-events')` — this is the JSON event channel for transcripts, interruptions, persona changes, etc.
6. `createOffer()` → `setLocalDescription(offer)`.
7. `POST` the SDP offer to `https://api.openai.com/v1/realtime?model=gpt-realtime-2` with headers `Authorization: Bearer ${ek}` and `Content-Type: application/sdp`; body is `offer.sdp`.
8. Read the response text as the answer SDP → `setRemoteDescription({ type: 'answer', sdp })`.
9. Connection is live. Update the status indicator on `pc.connectionstatechange` and `dc.onopen`.

On **Stop**: stop all mic tracks, `dc.close()`, `pc.close()`, reset status.

---

## Event handling (`dc.onmessage`) — this is what powers your eval

Every realtime event arrives as JSON on the data channel. Wire these into the UI:

- **Transcript (assistant):** accumulate `response.output_audio_transcript.delta` events into the live transcript; finalize on the matching `.done`.
- **Transcript (user):** show input transcription deltas/final so the tester sees what the model heard (key for debugging "it misheard me").
- **Interruptions:** when the user starts talking over the model, the server emits `input_audio_buffer.speech_started`. Log it, and visibly mark in the transcript that the model was cut off. This is the signal your interruption eval is grading.
- **Everything else → event log:** dump the raw event `type` (and key fields) into a scrolling log panel with timestamps. This panel is how you'll judge latency and diagnose weirdness, so don't skimp on it.

For latency: log a client timestamp when the user stops speaking and another when the first audio transcript delta arrives; show the delta in ms. Perceived latency is the number that actually matters for your eval, and this makes it visible instead of vibes.

---

## TruBase persona & simulated actions

**Default role:** Telecom construction expert copilot for TruBase—credible on tower/small-cell/fiber workflows, site/job status, field notes. Not a generic assistant.

**Simulated capabilities (no backend):**

- **Look up site** — by name, site ID, or rough location; return ID, name, region, status, linked jobs
- **Look up job** — by job number, site, or status; return number, site, status, crew/GC, dates, blockers
- **Add note** — confirm site or job, repeat note text, say it was saved to TruBase

**Mock data:** `public/trubase-fixture.json` with a handful of linked sites and jobs. `app.js` loads it on Start and embeds it in instructions so *"Look up Cedar Ridge"* and *"Status on job TB-1042"* stay consistent across turns.

**Sample demo phrases:** "Look up site Cedar Ridge", "What's the status on job TB-1042?", "Add a note on TB-1042: permit delayed until Friday."

---

## Persona / instruction switching (powers the persona + instruction-following evals)

Send a `session.update` event over the data channel to change behavior live, e.g.:

```json
{ "type": "session.update",
  "session": { "instructions": "You are the TruBase voice assistant in project-manager mode. Focus on schedule, dependencies, and blockers. Still simulate site/job lookups and notes. Keep answers under 3 sentences unless asked for detail." } }
```

Build 3–4 preset persona buttons tuned for TruBase:

- **Field assistant (default)** — balanced telecom + TruBase help
- **Project manager** — schedule, blockers, who needs to be on site
- **Permit & compliance** — documentation-focused, flags missing permits
- **Terse field mode** — minimal words

Bonus: a reasoning-effort dropdown that sends `session.update` with the new effort level so the tester can feel the latency/quality tradeoff in real time.

---

## UI (`public/index.html`)

- **TruBase Voice Demo** header; subtitle that lookups/notes are simulated.
- **Sample commands** hint row (site lookup, job lookup, add note).
- **Start / Stop** buttons (Stop disabled until connected).
- **Connection status** indicator: disconnected → connecting → live → error.
- **Live transcript** pane (user + assistant, visually distinguished, cut-off turns marked).
- **Event log** pane (timestamped raw event types, scrolling, with a clear button).
- **Controls row:** voice selector, persona presets, reasoning-effort dropdown.
- **Latency readout:** last response's time-to-first-token in ms.

Keep it one screen, no framework. Vanilla JS is fine and keeps the focus on the model, not the build.

---

## Ordered build tasks (do these in order)

1. **Scaffold** the repo layout above. Add `.gitignore` (ignore `.env.local`, `node_modules`). Add `README.md` stub.
2. **Backend token endpoint** (`api/session.js`). Test with `curl -X POST localhost:3000/api/session` and confirm you get an `ek_...` value. Log the full response once to lock down the field name.
3. **Static shell** (`index.html` + `styles.css`): TruBase branding, buttons, status, two empty panes, controls row, sample command hints. No logic yet.
3b. **`trubase-fixture.json`** + TruBase instructions in `api/session.js` (fixture injected from client on Start).
4. **WebRTC connect** (`app.js`): implement the Start flow through step 9; get audio playing both ways. Acceptance: you can talk and hear a spoken reply in TruBase telecom-expert voice.
5. **Event log**: render all data-channel events with timestamps. Acceptance: log scrolls live during a conversation.
6. **Transcripts**: assistant + user transcription into the transcript pane. Acceptance: spoken words appear as text in near-real-time.
7. **Interruption surfacing**: detect `speech_started` mid-response, mark the cut-off turn. Acceptance: talking over the model is visibly logged.
8. **Stop / teardown**: clean disconnect, mic light off, status reset. Acceptance: Start→Stop→Start works repeatedly with no leaked tracks.
9. **Latency readout**: time-to-first-token display.
10. **Controls**: voice selector, TruBase persona presets, reasoning-effort dropdown, all via `session.update`.
11. **Deploy to Vercel Hobby**: import on personal account, `OPENAI_API_KEY` on Production, confirm `/api/session` and mic over `https://<project>.vercel.app`.
12. **Write the test script into the README** (copy the checklist below).

---

## Manual test checklist (run after deploy — this IS the evaluation)

**Latency**
- [ ] Time-to-first-token feels conversational (subjectively <~1s)
- [ ] No awkward dead air between turns
- [ ] Compare `low` vs `high` reasoning effort — is the latency cost worth the quality gain?

**Interruption handling**
- [ ] Say "stop" mid-response → model halts promptly
- [ ] Talk over it with a new topic → it abandons the old answer and adapts
- [ ] "Give me the short version" mid-answer → it shortens

**Voice quality**
- [ ] `marin`/`cedar` sound natural, not robotic
- [ ] Personality stays consistent across a long turn
- [ ] A/B against a legacy voice — is the new voice clearly better?

**Conversational ability**
- [ ] Stays on topic across turns
- [ ] Asks useful follow-ups when planning
- [ ] Handles corrections ("no, I meant X") gracefully

**Context retention**
- [ ] "My name is Mark." … later: "What's my name?"
- [ ] "I'm building a voice app." … later: "What am I working on?"

**TruBase simulated actions**
- [ ] "Look up site Cedar Ridge" (or fixture name) → consistent site details
- [ ] "Status on job TB-1042" → job linked to site, plausible status
- [ ] "Add a note on TB-1042: …" → confirms note and says saved to TruBase
- [ ] Later: "What did I add to TB-1042?" → recalls the note from context

**Instruction following / persona**
- [ ] Switch to "project manager" preset → more schedule/blocker language
- [ ] Holds the persona over several turns
- [ ] Respects a "never do X" instruction

**Multi-turn reasoning**
- [ ] "Help me plan a software project" → it asks clarifying questions, then refines the plan across turns without losing the thread

**Stability**
- [ ] 5-minute conversation with no disconnect
- [ ] Start/Stop/Start cycles cleanly
- [ ] Works in Chrome and Safari

---

## Done criteria

The demo is done when, over HTTPS on Vercel, a tester can: click Start, grant mic access, hold a natural TruBase-flavored conversation with `gpt-realtime-2` (telecom expert, simulated site/job lookups and notes), interrupt it and have it adapt, watch transcript + events update live, switch TruBase personas mid-call, and click Stop cleanly — and the test checklist above can be run end to end.

---

## Gotchas (give these to Cursor explicitly)

- Use `client_secrets`, never `sessions`. The beta is gone.
- Read the token from `data.value`, not `data.client_secret.value`.
- Mint the token on each Start; it expires in ~60s, so don't fetch it on page load and sit on it.
- Connect only inside a user-gesture handler (the Start click) or autoplay/mic will be blocked.
- The SDP POST goes to `…/v1/realtime?model=gpt-realtime-2` with `Content-Type: application/sdp` and the **ephemeral** key as Bearer — not your real key.
- `OPENAI_API_KEY` lives only in Vercel env vars / `.env.local`. It must never reach `public/`.
- Mic only works over HTTPS (or `localhost`).
```
