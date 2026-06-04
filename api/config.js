import {
  BASE_INSTRUCTIONS,
  INTRO_GREETING_INSTRUCTIONS,
} from "../lib/instructions.js";
import { REALTIME_TOOLS } from "../lib/tools.js";
import { DEFAULT_VOICE, REALTIME_VOICES } from "../lib/voices.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  return res.status(200).json({
    baseInstructions: BASE_INSTRUCTIONS,
    introGreetingInstructions: INTRO_GREETING_INSTRUCTIONS,
    tools: REALTIME_TOOLS,
    voices: REALTIME_VOICES,
    defaultVoice: DEFAULT_VOICE,
  });
}
