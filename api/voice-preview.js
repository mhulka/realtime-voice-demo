import { synthesizeVoicePreview } from "../lib/voice-preview.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  let body = {};
  try {
    if (req.body) {
      body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    }
  } catch {
    return res.status(400).json({ error: "Invalid JSON body" });
  }

  const result = await synthesizeVoicePreview(body.voice);
  if (result.contentType) {
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(result.body);
  }

  return res.status(result.status).json(result.body);
}
