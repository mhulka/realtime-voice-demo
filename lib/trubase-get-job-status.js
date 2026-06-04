import { buildProxyMeta } from "./trubase-proxy.js";

const DEFAULT_JOB_STATUS_BASE =
  "https://stage.trubase.com/api/agent/job-status";

function resolveJobId(args) {
  return (args.job_id || args.jobId || "").trim();
}

export async function trubaseGetJobStatus(args = {}) {
  const apiKey = process.env.TN_API_KEY;
  const jobStatusBase =
    process.env.TRUBASE_JOB_STATUS_BASE_URL || DEFAULT_JOB_STATUS_BASE;
  const modelArguments = { ...args };

  const job_id = resolveJobId(args);

  if (!apiKey) {
    const url = `${jobStatusBase}/{job_id}`;
    return {
      status: 500,
      body: {
        proxy: buildProxyMeta({
          localRoute: "GET /api/job-status/{job_id}",
          upstreamMethod: "GET",
          url,
          payload: { job_id },
          modelArguments,
          durationMs: 0,
          error: "TN_API_KEY is not configured in .env.local",
        }),
        trubaseResponse: null,
      },
    };
  }

  if (!job_id) {
    return {
      status: 400,
      body: {
        proxy: buildProxyMeta({
          localRoute: "GET /api/job-status/{job_id}",
          upstreamMethod: "GET",
          url: `${jobStatusBase}/{job_id}`,
          payload: { job_id },
          modelArguments,
          durationMs: 0,
          error:
            "job_id is required (from getSiteJobs results or exactly as the user provided)",
        }),
        trubaseResponse: null,
      },
    };
  }

  const url = `${jobStatusBase}/${encodeURIComponent(job_id)}`;
  const localRoute = `GET /api/job-status/${job_id}`;
  const payload = { job_id };
  const started = performance.now();

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "tn-api-key": apiKey,
      },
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
      upstreamMethod: "GET",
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
          upstreamMethod: "GET",
          url,
          payload,
          modelArguments,
          durationMs: Math.round(performance.now() - started),
          error: err.message || "TruBase get job status request failed",
        }),
        trubaseResponse: null,
      },
    };
  }
}
