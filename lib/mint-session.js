import { buildSessionInstructions } from "./instructions.js";
import { REALTIME_TOOLS } from "./tools.js";
import { DEFAULT_VOICE } from "./voices.js";

const REALTIME_MODEL = "gpt-realtime-2";
const CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";

function buildSessionBody({ instructions, voice, reasoningEffort }) {
  const session = {
    type: "realtime",
    model: REALTIME_MODEL,
    instructions,
    output_modalities: ["audio"],
    audio: {
      input: {
        transcription: { model: "gpt-4o-mini-transcribe" },
      },
      output: { voice: voice || DEFAULT_VOICE },
    },
  };

  if (reasoningEffort) {
    session.reasoning = { effort: reasoningEffort };
  }

  session.tools = REALTIME_TOOLS;
  session.tool_choice = "auto";

  return { session };
}

export async function mintSessionToken(body = {}) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return {
      status: 500,
      body: {
        error:
          "OPENAI_API_KEY is not configured. Add it to .env.local for local dev.",
      },
    };
  }

  const clientSiteCode =
    body.client_site_code ||
    body.clientSiteCode ||
    process.env.TRUBASE_SITE_CODE ||
    null;

  const sessionPayload = buildSessionBody({
    instructions:
      body.instructions ||
      buildSessionInstructions({ clientSiteCode }),
    voice: body.voice,
    reasoningEffort: body.reasoning_effort || body.reasoningEffort || "medium",
  });

  const safetyId =
    process.env.OPENAI_SAFETY_IDENTIFIER || "trubase-voice-demo";

  try {
    const upstream = await fetch(CLIENT_SECRETS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": safetyId,
      },
      body: JSON.stringify(sessionPayload),
    });

    const data = await upstream.json();

    if (!upstream.ok) {
      return {
        status: upstream.status,
        body: {
          error: data.error?.message || "Failed to mint ephemeral token",
          details: data,
        },
      };
    }

    if (!data.value) {
      return {
        status: 502,
        body: {
          error: "Unexpected client_secrets response: missing value field",
          details: data,
        },
      };
    }

    return {
      status: 200,
      body: {
        value: data.value,
        expires_at: data.expires_at ?? null,
      },
    };
  } catch (err) {
    return {
      status: 500,
      body: { error: err.message || "Token request failed" },
    };
  }
}
