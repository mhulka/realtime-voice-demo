export function buildProxyMeta({
  localRoute,
  upstreamMethod,
  url,
  payload,
  modelArguments,
  upstreamStatus,
  upstreamStatusText,
  durationMs,
  error,
}) {
  return {
    source: "realtime-voice-demo",
    localRoute,
    upstreamUrl: url,
    upstreamMethod,
    upstreamStatus: upstreamStatus ?? null,
    upstreamStatusText: upstreamStatusText ?? null,
    durationMs,
    completedAt: new Date().toISOString(),
    modelArguments,
    sentToTruBase: payload,
    ...(error ? { error } : {}),
  };
}
