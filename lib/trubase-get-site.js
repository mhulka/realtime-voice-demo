import { buildProxyMeta } from "./trubase-proxy.js";

const DEFAULT_SITE_BASE =
  "https://stage.trubase.com/api/agent/site";

function resolveSiteIdentifier(args) {
  return (args.site || args.site_id || args.siteId || "").trim();
}

export async function trubaseGetSite(args = {}) {
  const apiKey = process.env.TN_API_KEY;
  const siteBase = process.env.TRUBASE_SITE_BASE_URL || DEFAULT_SITE_BASE;
  const modelArguments = { ...args };

  const site = resolveSiteIdentifier(args);

  if (!apiKey) {
    const url = `${siteBase}/{site}`;
    return {
      status: 500,
      body: {
        proxy: buildProxyMeta({
          localRoute: "GET /api/site/{site}",
          upstreamMethod: "GET",
          url,
          payload: { site },
          modelArguments,
          durationMs: 0,
          error: "TN_API_KEY is not configured in .env.local",
        }),
        trubaseResponse: null,
      },
    };
  }

  if (!site) {
    return {
      status: 400,
      body: {
        proxy: buildProxyMeta({
          localRoute: "GET /api/site/{site}",
          upstreamMethod: "GET",
          url: `${siteBase}/{site}`,
          payload: { site },
          modelArguments,
          durationMs: 0,
          error: "site is required (internal id from siteLookup or site code from context)",
        }),
        trubaseResponse: null,
      },
    };
  }

  const url = `${siteBase}/${encodeURIComponent(site)}`;
  const localRoute = `GET /api/site/${site}`;
  const payload = { site };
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
          error: err.message || "TruBase get site request failed",
        }),
        trubaseResponse: null,
      },
    };
  }
}
