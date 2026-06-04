import { buildProxyMeta } from "./trubase-proxy.js";

const DEFAULT_URL =
  "https://stage.trubase.com/api/agent/site-lookup";

export async function trubaseSiteLookup(args = {}) {
  const apiKey = process.env.TN_API_KEY;
  const url = process.env.TRUBASE_SITE_LOOKUP_URL || DEFAULT_URL;
  const modelArguments = { ...args };
  const localRoute = "POST /api/site-lookup";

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

  const query = (
    args.query ||
    args.site_id ||
    args.siteId ||
    args.site_name ||
    args.siteName ||
    ""
  ).trim();

  if (!query) {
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
          error: "query is required (site name or site ID)",
        }),
        trubaseResponse: null,
      },
    };
  }

  const payload = { query };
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
          error: err.message || "TruBase site lookup request failed",
        }),
        trubaseResponse: null,
      },
    };
  }
}
