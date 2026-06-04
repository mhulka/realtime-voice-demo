import { buildProxyMeta } from "./trubase-proxy.js";

const DEFAULT_URL =
  "https://stage.trubase.com/api/agent/jobs/add-note";

function resolveJobId(args) {
  return (args.job_id || args.jobId || "").trim();
}

function resolveNote(args) {
  return (args.note || "").trim();
}

export async function trubaseAddJobNote(args = {}) {
  const apiKey = process.env.TN_API_KEY;
  const url = process.env.TRUBASE_ADD_JOB_NOTE_URL || DEFAULT_URL;
  const modelArguments = { ...args };
  const localRoute = "POST /api/jobs/add-note";

  if (!apiKey) {
    return {
      status: 500,
      body: {
        proxy: buildProxyMeta({
          localRoute,
          upstreamMethod: "POST",
          url,
          payload: null,
          modelArguments,
          durationMs: 0,
          error: "TN_API_KEY is not configured in .env.local",
        }),
        trubaseResponse: null,
      },
    };
  }

  const job_id = resolveJobId(args);
  const note = resolveNote(args);

  if (!job_id) {
    return {
      status: 400,
      body: {
        proxy: buildProxyMeta({
          localRoute,
          upstreamMethod: "POST",
          url,
          payload: null,
          modelArguments,
          durationMs: 0,
          error:
            "job_id is required (from getSiteJobs, context, or as the user provided)",
        }),
        trubaseResponse: null,
      },
    };
  }

  if (!note) {
    return {
      status: 400,
      body: {
        proxy: buildProxyMeta({
          localRoute,
          upstreamMethod: "POST",
          url,
          payload: { job_id },
          modelArguments,
          durationMs: 0,
          error: "note is required (single-line message from the user)",
        }),
        trubaseResponse: null,
      },
    };
  }

  const payload = { job_id, note };
  const started = performance.now();

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "tn-api-key": apiKey,
      },
      body: JSON.stringify(payload),
    });

    const durationMs = Math.round(performance.now() - started);
    const text = await res.text();
    let trubaseResponse;
    try {
      trubaseResponse = text ? JSON.parse(text) : {};
    } catch {
      trubaseResponse = { raw: text };
    }

    const proxy = buildProxyMeta({
      localRoute,
      upstreamMethod: "POST",
      url,
      payload,
      modelArguments,
      upstreamStatus: res.status,
      upstreamStatusText: res.statusText,
      durationMs,
    });

    if (!res.ok) {
      return {
        status: res.status,
        body: {
          proxy: {
            ...proxy,
            error:
              trubaseResponse.message ||
              trubaseResponse.error ||
              `TruBase returned ${res.status}`,
          },
          trubaseResponse,
        },
      };
    }

    return { status: 200, body: { proxy, trubaseResponse } };
  } catch (err) {
    return {
      status: 500,
      body: {
        proxy: buildProxyMeta({
          localRoute,
          upstreamMethod: "POST",
          url,
          payload,
          modelArguments,
          durationMs: Math.round(performance.now() - started),
          error: err.message || "TruBase add job note request failed",
        }),
        trubaseResponse: null,
      },
    };
  }
}
