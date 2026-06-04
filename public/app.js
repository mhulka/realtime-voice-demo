const REALTIME_MODEL = "gpt-realtime-2";
const REALTIME_CALLS_URL = "https://api.openai.com/v1/realtime/calls";

const $ = (id) => document.getElementById(id);

/** Shared with server via GET /api/config */
let sessionConfig = null;

/** Optional preloaded site code: ?site=LA03587C in URL */
function getClientSiteCode() {
  const fromUrl = new URLSearchParams(window.location.search).get("site");
  return fromUrl?.trim() || null;
}

const statusEl = $("status");
const latencyEl = $("latency");
const transcriptEl = $("transcript");
const eventLogEl = $("event-log");
const btnStart = $("btn-start");
const btnStop = $("btn-stop");
const btnClearLog = $("btn-clear-log");
const voiceSelect = $("voice-select");
const btnPreviewVoice = $("btn-preview-voice");
const voicePreviewAudio = $("voice-preview-audio");
const reasoningSelect = $("reasoning-select");
const remoteAudio = $("remote-audio");
const contentModal = $("content-modal");
const contentModalTitle = $("content-modal-title");
const contentModalBody = $("content-modal-body");
const contentModalClose = $("content-modal-close");

const CLIENT_TOOLS = new Set(["displayContent", "endConversation"]);

let pc = null;
let dc = null;
let micStream = null;
let connecting = false;
let introGreetingSent = false;
let introGreetingTimer = null;
let hangUpTimer = null;
let hangUpScheduled = false;
let voicePreviewAbort = null;
let voicePreviewObjectUrl = null;

const HANGUP_PHRASE_RE =
  /\b(good\s*bye|goodbye|bye\s*bye|hang\s*up|end\s+(the\s+)?call|that'?s\s+all|we'?re\s+done|stop\s+(the\s+)?call|disconnect|i'?m\s+done|talk\s+later|have\s+a\s+good\s+(one|day|night))\b/i;

let assistantTurnEl = null;
let userTurnEl = null;
let assistantText = "";
let userText = "";
let awaitingAssistant = false;
let latencyStart = null;
const processedCallIds = new Set();
const toolBubbleByCallId = new Map();

const TOOL_LABELS = {
  siteLookup: "Site Lookup",
  getSite: "Get Site",
  getSiteJobs: "Get Site Jobs",
  getJobStatus: "Get Job Status",
  addJobNote: "Add Job Note",
  displayContent: "Display Content",
  endConversation: "End Call",
};

function cancelHangUp() {
  if (hangUpTimer) clearTimeout(hangUpTimer);
  hangUpTimer = null;
  hangUpScheduled = false;
}

function scheduleHangUp(delayMs = 2200) {
  if (!pc) return;
  if (hangUpTimer) clearTimeout(hangUpTimer);
  hangUpScheduled = true;
  hangUpTimer = setTimeout(() => {
    hangUpTimer = null;
    hangUpScheduled = false;
    if (pc) disconnect();
  }, delayMs);
  appendLog(`Hang up in ${delayMs}ms`, "log-line-warn");
}

function userWantsHangUp(text) {
  return HANGUP_PHRASE_RE.test(String(text || "").trim());
}

function toolErrorLocalRoute(name) {
  if (name === "displayContent") return "client://displayContent";
  if (name === "endConversation") return "client://endConversation";
  if (name === "getSite") return "GET /api/site/{site}";
  if (name === "getSiteJobs") return "GET /api/site/{site_id}/jobs";
  if (name === "getJobStatus") return "GET /api/job-status/{job_id}";
  if (name === "addJobNote") return "POST /api/jobs/add-note";
  return "POST /api/site-lookup";
}

function renderDisplayHtml(container, html) {
  container.replaceChildren();
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const allowed = new Set(["B", "BR"]);
  tpl.content.querySelectorAll("*").forEach((node) => {
    if (!allowed.has(node.tagName)) {
      const frag = document.createDocumentFragment();
      while (node.firstChild) frag.appendChild(node.firstChild);
      node.replaceWith(frag);
    }
  });
  container.appendChild(tpl.content);
}

function showContentModal(title, content, format = "text") {
  contentModalTitle.textContent = title || "Preview";
  contentModalBody.className = "content-modal-body";
  if (format === "html") {
    renderDisplayHtml(contentModalBody, content);
  } else {
    contentModalBody.classList.add("content-modal-body--text");
    contentModalBody.textContent = content;
  }
  contentModal.hidden = false;
  contentModal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  contentModalClose.focus();
}

function hideContentModal() {
  contentModal.hidden = true;
  contentModal.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
  contentModalBody.replaceChildren();
}

contentModalClose.addEventListener("click", hideContentModal);
contentModal.querySelectorAll("[data-modal-close]").forEach((el) => {
  el.addEventListener("click", hideContentModal);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !contentModal.hidden) hideContentModal();
});

async function runTool(name, args) {
  if (name === "siteLookup") {
    const res = await fetch("/api/site-lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  }
  if (name === "getSite") {
    const site = encodeURIComponent(
      args.site || args.site_id || args.siteId || ""
    );
    if (!site) {
      return {
        ok: false,
        status: 400,
        data: {
          proxy: {
            source: "realtime-voice-demo",
            localRoute: "GET /api/site/{site}",
            error:
              "site is required (internal id from siteLookup or code from context)",
            modelArguments: args,
          },
          trubaseResponse: null,
        },
      };
    }
    const res = await fetch(`/api/site/${site}`);
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  }
  if (name === "getSiteJobs") {
    const site = encodeURIComponent(
      args.site || args.site_id || args.siteId || ""
    );
    if (!site) {
      return {
        ok: false,
        status: 400,
        data: {
          proxy: {
            source: "realtime-voice-demo",
            localRoute: "GET /api/site/{site_id}/jobs",
            error:
              "site is required (internal id from siteLookup after user selected a site)",
            modelArguments: args,
          },
          trubaseResponse: null,
        },
      };
    }
    const res = await fetch(`/api/site/${site}/jobs`);
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  }
  if (name === "getJobStatus") {
    const job_id = encodeURIComponent(args.job_id || args.jobId || "");
    if (!job_id) {
      return {
        ok: false,
        status: 400,
        data: {
          proxy: {
            source: "realtime-voice-demo",
            localRoute: "GET /api/job-status/{job_id}",
            error:
              "job_id is required (from getSiteJobs or as the user provided)",
            modelArguments: args,
          },
          trubaseResponse: null,
        },
      };
    }
    const res = await fetch(`/api/job-status/${job_id}`);
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  }
  if (name === "addJobNote") {
    const job_id = (args.job_id || args.jobId || "").trim();
    const note = (args.note || "").trim();
    if (!job_id || !note) {
      return {
        ok: false,
        status: 400,
        data: {
          proxy: {
            source: "realtime-voice-demo",
            localRoute: "POST /api/jobs/add-note",
            error: !job_id
              ? "job_id is required (from getSiteJobs or as the user provided)"
              : "note is required (single-line message from the user)",
            modelArguments: args,
          },
          trubaseResponse: null,
        },
      };
    }
    const res = await fetch("/api/jobs/add-note", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id, note }),
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  }
  if (name === "displayContent") {
    const title = (args.title || "Preview").trim();
    const content = (args.content || "").trim();
    const format =
      String(args.format || "text").toLowerCase() === "html" ? "html" : "text";
    if (!content) {
      return {
        ok: false,
        status: 400,
        data: {
          client: true,
          error: "content is required",
          modelArguments: args,
        },
      };
    }
    showContentModal(title, content, format);
    return {
      ok: true,
      status: 200,
      data: {
        client: true,
        displayed: true,
        title,
        format,
        message:
          "Content is on the preview screen. Do NOT read it aloud. Say only one brief line that it is on screen, then wait. Only read aloud if the user explicitly asks you to.",
      },
    };
  }
  if (name === "endConversation") {
    scheduleHangUp(2200);
    return {
      ok: true,
      status: 200,
      data: {
        client: true,
        ending: true,
        message: "Call ending; session will disconnect.",
      },
    };
  }
  return {
    ok: false,
    status: 400,
    data: { error: `Unknown tool: ${name}` },
  };
}

function setStatus(state, label) {
  statusEl.className = `status status-${state}`;
  statusEl.textContent = label;
}

function formatTime() {
  return new Date().toLocaleTimeString("en-US", { hour12: false });
}

function appendLog(line, className = "") {
  const span = document.createElement("span");
  if (className) span.className = className;
  span.textContent = `[${formatTime()}] ${line}`;
  eventLogEl.appendChild(span);
  eventLogEl.appendChild(document.createTextNode("\n"));
  eventLogEl.scrollTop = eventLogEl.scrollHeight;
}

async function loadSessionConfig() {
  if (sessionConfig) return sessionConfig;
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error("Failed to load session config");
  sessionConfig = await res.json();
  return sessionConfig;
}

function buildInstructions() {
  const base = sessionConfig?.baseInstructions ?? "";
  const clientSiteCode = getClientSiteCode();
  const clientContext = clientSiteCode
    ? `\n\nCLIENT_SITE_CONTEXT (use as getSite "site" when user means this site):\n${JSON.stringify({ site: clientSiteCode })}`
    : "\n\nCLIENT_SITE_CONTEXT: not set";
  return `${base}${clientContext}`;
}

function syncSessionWithTools() {
  if (!dc || dc.readyState !== "open" || !sessionConfig) return;
  sendSessionUpdate({
    type: "realtime",
    model: REALTIME_MODEL,
    instructions: buildInstructions(),
    tools: sessionConfig.tools,
    tool_choice: "auto",
  });
}

function createTurn(role, label) {
  const el = document.createElement("div");
  el.className = `turn turn-${role} turn-live`;
  el.innerHTML = `<span class="turn-label">${label}</span><span class="turn-body"></span>`;
  transcriptEl.appendChild(el);
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
  return el;
}

function finalizeTurn(el) {
  if (!el) return;
  el.classList.remove("turn-live");
}

function markAssistantCutoff() {
  if (assistantTurnEl) {
    assistantTurnEl.classList.add("turn-cutoff");
    const label = assistantTurnEl.querySelector(".turn-label");
    if (label) label.textContent = "Assistant (interrupted)";
  }
  appendLog("User interrupted — speech_started", "log-line-warn");
}

function updateTurnBody(el, text) {
  const body = el?.querySelector(".turn-body");
  if (body) body.textContent = text;
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

function setLatency(ms) {
  latencyEl.textContent = `Latency: ${ms} ms`;
}

function formatToolLabel(name) {
  return TOOL_LABELS[name] || name.replace(/([A-Z])/g, " $1").trim();
}

function formatJson(value) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function addToolBubble(callId, toolName, request) {
  const label = formatToolLabel(toolName);
  const isClient = CLIENT_TOOLS.has(toolName);
  const details = document.createElement("details");
  details.className = `turn turn-tool turn-tool-pending${isClient ? " turn-tool-client" : ""}`;
  details.dataset.callId = callId;
  details.dataset.toolName = toolName;

  const summary = document.createElement("summary");
  summary.textContent = `Using tool · ${label}…`;
  details.appendChild(summary);

  const body = document.createElement("div");
  body.className = "tool-detail";

  const reqBlock = document.createElement("div");
  reqBlock.className = "tool-block";
  reqBlock.innerHTML = `<div class="tool-block-label">Model arguments (what the AI sent)</div>`;
  const reqPre = document.createElement("pre");
  reqPre.className = "tool-json";
  reqPre.textContent = formatJson(request);
  reqBlock.appendChild(reqPre);

  const resBlock = document.createElement("div");
  resBlock.className = "tool-block";
  resBlock.innerHTML = `<div class="tool-block-label">${isClient ? "Client result" : "Server proxy + TruBase response"}</div>`;
  const resPre = document.createElement("pre");
  resPre.className = "tool-json tool-json-response";
  resPre.textContent = isClient
    ? "Showing on screen…"
    : "Calling TruBase…";
  resBlock.appendChild(resPre);

  body.appendChild(reqBlock);
  body.appendChild(resBlock);
  details.appendChild(body);

  transcriptEl.appendChild(details);
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
  toolBubbleByCallId.set(callId, details);
  return details;
}

function updateToolBubble(callId, { ok, status, data }) {
  const details = toolBubbleByCallId.get(callId);
  if (!details) return;

  const toolLabel = formatToolLabel(details.dataset.toolName || "tool");
  const summary = details.querySelector("summary");
  const resPre = details.querySelector(".tool-json-response");

  const proxy = data?.proxy;
  const isClient = data?.client === true;
  details.classList.remove("turn-tool-pending", "turn-tool-ok", "turn-tool-error");
  if (ok) {
    details.classList.add("turn-tool-ok");
    const via = isClient
      ? data?.ending
        ? " · ending call"
        : " · on screen"
      : proxy?.upstreamStatus
        ? ` · HTTP ${proxy.upstreamStatus}${proxy.durationMs != null ? ` · ${proxy.durationMs}ms` : ""}`
        : "";
    summary.textContent = `Used tool · ${toolLabel}${via}`;
  } else {
    details.classList.add("turn-tool-error");
    const via = proxy?.upstreamStatus
      ? ` · HTTP ${proxy.upstreamStatus}`
      : status
        ? ` (${status})`
        : "";
    summary.textContent = `Tool failed · ${toolLabel}${via}`;
  }

  if (resPre) {
    resPre.textContent = formatJson(data);
  }
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

function sendSessionUpdate(patch) {
  if (!dc || dc.readyState !== "open") return;
  dc.send(
    JSON.stringify({
      type: "session.update",
      session: patch,
    })
  );
  const summary = patch.tools
    ? "session.update (instructions + tools)"
    : `session.update → ${JSON.stringify(patch)}`;
  appendLog(summary);
}

function applyVoice() {
  sendSessionUpdate({
    type: "realtime",
    model: REALTIME_MODEL,
    audio: { output: { voice: voiceSelect.value } },
  });
}

function applyReasoning() {
  sendSessionUpdate({
    type: "realtime",
    model: REALTIME_MODEL,
    reasoning: { effort: reasoningSelect.value },
  });
}

function sendClientEvent(event) {
  if (!dc || dc.readyState !== "open") return;
  dc.send(JSON.stringify(event));
}

const DEFAULT_INTRO_GREETING =
  'Say only one short spoken sentence to open the session, such as "How can I help?" or "What are we doing today?" Do not introduce yourself at length or list capabilities. Do not call any tools.';

function scheduleIntroGreeting() {
  if (introGreetingTimer) clearTimeout(introGreetingTimer);
  introGreetingTimer = setTimeout(() => {
    introGreetingTimer = null;
    sendIntroGreeting();
  }, 400);
}

function sendIntroGreeting() {
  if (!dc || dc.readyState !== "open" || introGreetingSent) return;
  introGreetingSent = true;
  awaitingAssistant = true;
  const instructions =
    sessionConfig?.introGreetingInstructions ?? DEFAULT_INTRO_GREETING;
  sendClientEvent({
    type: "response.create",
    response: {
      instructions,
      tool_choice: "none",
      max_output_tokens: 40,
    },
  });
  appendLog("Intro greeting");
}

function sendFunctionOutput(callId, output, continueResponse = true) {
  sendClientEvent({
    type: "conversation.item.create",
    item: {
      type: "function_call_output",
      call_id: callId,
      output,
    },
  });
  if (continueResponse) sendClientEvent({ type: "response.create" });
}

async function handleFunctionCall(item) {
  const callId = item.call_id;
  const name = item.name;
  if (!callId || processedCallIds.has(callId)) return;
  processedCallIds.add(callId);

  let args = {};
  try {
    args = JSON.parse(item.arguments || "{}");
  } catch {
    args = {};
  }

  addToolBubble(callId, name, args);

  try {
    const { ok, status, data } = await runTool(name, args);
    updateToolBubble(callId, { ok, status, data });
    let output;
    if (data?.client) {
      output = ok
        ? {
            success: true,
            message: data.message,
            ...(data.displayed != null ? { displayed: data.displayed } : {}),
            ...(data.ending ? { ending: true } : {}),
          }
        : { error: data.error || "client tool failed" };
    } else if (ok && data?.trubaseResponse != null) {
      output = data.trubaseResponse;
    } else if (data?.proxy?.error) {
      output = { error: data.proxy.error, details: data };
    } else {
      output = data;
    }
    const continueResponse = !(ok && data?.ending);
    sendFunctionOutput(callId, JSON.stringify(output), continueResponse);
  } catch (err) {
    const errPayload = {
      proxy: {
        source: "realtime-voice-demo",
        localRoute: toolErrorLocalRoute(name),
        error: err.message || "tool request failed",
        modelArguments: args,
        completedAt: new Date().toISOString(),
      },
      trubaseResponse: null,
    };
    updateToolBubble(callId, { ok: false, data: errPayload });
    sendFunctionOutput(callId, JSON.stringify({ error: errPayload.proxy.error }));
  }
}

function extractFunctionCalls(ev) {
  const calls = [];
  const output = ev.response?.output ?? ev.output ?? [];
  for (const item of output) {
    if (item?.type === "function_call") calls.push(item);
  }
  if (ev.item?.type === "function_call") calls.push(ev.item);
  return calls;
}

async function mintToken() {
  const res = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      instructions: buildInstructions(),
      voice: voiceSelect.value,
      reasoning_effort: reasoningSelect.value,
      client_site_code: getClientSiteCode(),
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Session error ${res.status}`);
  }
  if (!data.value) {
    throw new Error("No ephemeral token in response (expected data.value)");
  }
  return data.value;
}

async function connect() {
  if (connecting || pc) return;
  connecting = true;
  btnStart.disabled = true;
  setStatus("connecting", "Connecting");
  try {
    await loadSessionConfig();
    const ek = await mintToken();
    appendLog("Ephemeral token minted");

    pc = new RTCPeerConnection();
    dc = pc.createDataChannel("oai-events");

    pc.ontrack = (e) => {
      remoteAudio.srcObject = e.streams[0];
    };

    pc.onconnectionstatechange = () => {
      const s = pc?.connectionState;
      if (s === "connected") setStatus("live", "Live");
      else if (s === "failed" || s === "disconnected") {
        if (s === "failed") setStatus("error", "Error");
      }
    };

    dc.onopen = () => {
      setStatus("live", "Live");
      btnStop.disabled = false;
      appendLog("Data channel open");
      syncSessionWithTools();
      scheduleIntroGreeting();
    };

    dc.onmessage = (e) => handleEvent(JSON.parse(e.data));

    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    pc.addTrack(micStream.getTracks()[0]);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const sdpRes = await fetch(REALTIME_CALLS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ek}`,
        "Content-Type": "application/sdp",
      },
      body: offer.sdp,
    });

    if (!sdpRes.ok) {
      const errText = await sdpRes.text();
      throw new Error(`SDP exchange failed (${sdpRes.status}): ${errText}`);
    }

    const answerSdp = await sdpRes.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    appendLog("WebRTC connected");
  } catch (err) {
    appendLog(err.message, "log-line-error");
    setStatus("error", "Error");
    disconnect();
  } finally {
    connecting = false;
    if (!pc) btnStart.disabled = false;
  }
}

function disconnect() {
  if (introGreetingTimer) {
    clearTimeout(introGreetingTimer);
    introGreetingTimer = null;
  }
  introGreetingSent = false;
  cancelHangUp();
  stopVoicePreview();
  hideContentModal();
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (dc) {
    try {
      dc.close();
    } catch {
      /* ignore */
    }
    dc = null;
  }
  if (pc) {
    try {
      pc.close();
    } catch {
      /* ignore */
    }
    pc = null;
  }
  remoteAudio.srcObject = null;
  assistantTurnEl = null;
  userTurnEl = null;
  assistantText = "";
  userText = "";
  awaitingAssistant = false;
  latencyStart = null;
  processedCallIds.clear();
  toolBubbleByCallId.clear();
  btnStop.disabled = true;
  btnStart.disabled = false;
  setStatus("disconnected", "Disconnected");
  appendLog("Disconnected");
}

const QUIET_EVENT_TYPES = new Set([
  "response.function_call_arguments.delta",
  "response.function_call_arguments.done",
]);

function handleEvent(ev) {
  const type = ev.type ?? "unknown";

  if (
    type === "response.done" ||
    type === "response.completed" ||
    type === "response.output_item.done"
  ) {
    for (const call of extractFunctionCalls(ev)) {
      handleFunctionCall(call);
    }
  }

  if (!QUIET_EVENT_TYPES.has(type)) {
    const summary = summarizeEvent(ev);
    appendLog(`${type}${summary ? ` — ${summary}` : ""}`);
  }

  if (type === "input_audio_buffer.speech_started") {
    if (awaitingAssistant) markAssistantCutoff();
  }

  if (type === "input_audio_buffer.speech_stopped") {
    latencyStart = performance.now();
    awaitingAssistant = true;
  }

  const userDelta =
    ev.delta ??
    ev.transcript ??
    (type.includes("input_audio_transcription") && ev.transcript);
  if (
    type === "conversation.item.input_audio_transcription.delta" ||
    type === "input_audio_buffer.transcription.delta"
  ) {
    if (!userTurnEl) {
      finalizeTurn(assistantTurnEl);
      assistantTurnEl = null;
      assistantText = "";
      userTurnEl = createTurn("user", "You");
      userText = "";
    }
    userText += ev.delta ?? "";
    updateTurnBody(userTurnEl, userText);
  }

  if (
    type === "conversation.item.input_audio_transcription.completed" ||
    type === "input_audio_buffer.transcription.completed"
  ) {
    const final = ev.transcript ?? userText;
    userText = final;
    if (!userTurnEl) userTurnEl = createTurn("user", "You");
    updateTurnBody(userTurnEl, userText);
    finalizeTurn(userTurnEl);
    userTurnEl = null;
    if (userWantsHangUp(final)) {
      appendLog("User sign-off detected");
      scheduleHangUp(3500);
    }
    userText = "";
  }

  if (
    type === "response.output_audio_transcript.delta" ||
    type === "response.output_text.delta"
  ) {
    if (latencyStart != null) {
      const ms = Math.round(performance.now() - latencyStart);
      setLatency(ms);
      latencyStart = null;
    }
    if (!assistantTurnEl) {
      finalizeTurn(userTurnEl);
      userTurnEl = null;
      userText = "";
      assistantTurnEl = createTurn("assistant", "TruBase");
      assistantText = "";
    }
    assistantText += ev.delta ?? "";
    updateTurnBody(assistantTurnEl, assistantText);
  }

  if (
    type === "response.output_audio_transcript.done" ||
    type === "response.output_text.done"
  ) {
    if (ev.transcript) assistantText = ev.transcript;
    if (!assistantTurnEl) assistantTurnEl = createTurn("assistant", "TruBase");
    updateTurnBody(assistantTurnEl, assistantText);
    finalizeTurn(assistantTurnEl);
    assistantTurnEl = null;
    assistantText = "";
    awaitingAssistant = false;
  }

  if (type === "response.done" || type === "response.completed") {
    awaitingAssistant = false;
    finalizeTurn(assistantTurnEl);
    assistantTurnEl = null;
    assistantText = "";
  }

  if (type === "error") {
    appendLog(ev.error?.message ?? JSON.stringify(ev), "log-line-error");
    setStatus("error", "Error");
  }
}

function summarizeEvent(ev) {
  if (ev.delta) return String(ev.delta).slice(0, 40);
  if (ev.transcript) return String(ev.transcript).slice(0, 40);
  if (ev.error?.message) return ev.error.message;
  return "";
}

btnStart.addEventListener("click", connect);
btnStop.addEventListener("click", disconnect);
btnClearLog.addEventListener("click", () => {
  eventLogEl.textContent = "";
});

function stopVoicePreview() {
  if (voicePreviewAbort) {
    voicePreviewAbort.abort();
    voicePreviewAbort = null;
  }
  voicePreviewAudio.pause();
  if (voicePreviewObjectUrl) {
    URL.revokeObjectURL(voicePreviewObjectUrl);
    voicePreviewObjectUrl = null;
  }
}

async function previewSelectedVoice() {
  const voice = voiceSelect.value;
  stopVoicePreview();
  voicePreviewAbort = new AbortController();
  btnPreviewVoice.disabled = true;
  const prevLabel = btnPreviewVoice.textContent;
  btnPreviewVoice.textContent = "Playing…";
  try {
    const res = await fetch("/api/voice-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voice }),
      signal: voicePreviewAbort.signal,
    });
    if (!res.ok) {
      let message = `Preview failed (${res.status})`;
      try {
        const err = await res.json();
        if (err.error) message = err.error;
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    voicePreviewObjectUrl = URL.createObjectURL(blob);
    voicePreviewAudio.src = voicePreviewObjectUrl;
    await voicePreviewAudio.play();
    appendLog(`Voice preview: ${voice}`);
  } catch (err) {
    if (err.name !== "AbortError") {
      appendLog(`Voice preview: ${err.message}`, "log-line-error");
    }
  } finally {
    voicePreviewAbort = null;
    btnPreviewVoice.disabled = false;
    btnPreviewVoice.textContent = prevLabel;
  }
}

voicePreviewAudio.addEventListener("ended", () => {
  btnPreviewVoice.disabled = false;
  btnPreviewVoice.textContent = "Preview";
});

btnPreviewVoice.addEventListener("click", () => {
  if (voicePreviewAudio.paused) previewSelectedVoice();
  else stopVoicePreview();
});

voiceSelect.addEventListener("change", () => {
  stopVoicePreview();
  if (dc?.readyState === "open") applyVoice();
});

reasoningSelect.addEventListener("change", () => {
  if (dc?.readyState === "open") applyReasoning();
});
