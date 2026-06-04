import { REALTIME_VOICES } from "./voices.js";

const SPEECH_URL = "https://api.openai.com/v1/audio/speech";
export const VOICE_PREVIEW_TEXT = "How can I help?";

const ALLOWED_VOICES = new Set(REALTIME_VOICES.map((v) => v.id));

export async function synthesizeVoicePreview(voice) {
  const id = String(voice || "")
    .trim()
    .toLowerCase();

  if (!ALLOWED_VOICES.has(id)) {
    return {
      status: 400,
      body: { error: `Unknown voice: ${voice}` },
    };
  }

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

  try {
    const res = await fetch(SPEECH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: id,
        input: VOICE_PREVIEW_TEXT,
        response_format: "mp3",
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      let message = `Speech API returned ${res.status}`;
      try {
        const err = JSON.parse(text);
        message = err.error?.message || message;
      } catch {
        if (text) message = text.slice(0, 200);
      }
      return { status: res.status, body: { error: message } };
    }

    const audio = Buffer.from(await res.arrayBuffer());
    return {
      status: 200,
      body: audio,
      contentType: "audio/mpeg",
    };
  } catch (err) {
    return {
      status: 500,
      body: { error: err.message || "Voice preview failed" },
    };
  }
}
