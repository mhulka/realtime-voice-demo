import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { mintSessionToken } from "./lib/mint-session.js";
import { trubaseSiteLookup } from "./lib/trubase-site-lookup.js";
import {
  BASE_INSTRUCTIONS,
  INTRO_GREETING_INSTRUCTIONS,
} from "./lib/instructions.js";
import { REALTIME_TOOLS } from "./lib/tools.js";
import { trubaseGetSite } from "./lib/trubase-get-site.js";
import { trubaseGetSiteJobs } from "./lib/trubase-get-site-jobs.js";
import { trubaseGetJobStatus } from "./lib/trubase-get-job-status.js";
import { trubaseAddJobNote } from "./lib/trubase-add-job-note.js";
import { DEFAULT_VOICE, REALTIME_VOICES } from "./lib/voices.js";
import { synthesizeVoicePreview } from "./lib/voice-preview.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function loadEnvLocal() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res) {
  let urlPath = req.url?.split("?")[0] || "/";
  if (urlPath === "/") urlPath = "/index.html";
  const filePath = path.join(PUBLIC, path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, ""));
  if (!filePath.startsWith(PUBLIC)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

loadEnvLocal();

const server = http.createServer(async (req, res) => {
  const urlPath = req.url?.split("?")[0] || "/";

  if (urlPath === "/api/session" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = await mintSessionToken(body);
      sendJson(res, result.status, result.body);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (urlPath === "/api/config" && req.method === "GET") {
    sendJson(res, 200, {
      baseInstructions: BASE_INSTRUCTIONS,
      introGreetingInstructions: INTRO_GREETING_INSTRUCTIONS,
      tools: REALTIME_TOOLS,
      voices: REALTIME_VOICES,
      defaultVoice: DEFAULT_VOICE,
    });
    return;
  }

  if (urlPath === "/api/voice-preview" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = await synthesizeVoicePreview(body.voice);
      if (result.contentType) {
        res.writeHead(200, {
          "Content-Type": result.contentType,
          "Cache-Control": "no-store",
        });
        res.end(result.body);
      } else {
        sendJson(res, result.status, result.body);
      }
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  const jobStatusMatch = urlPath.match(/^\/api\/job-status\/([^/]+)$/);
  if (jobStatusMatch && req.method === "GET") {
    try {
      const job_id = decodeURIComponent(jobStatusMatch[1]);
      const result = await trubaseGetJobStatus({ job_id });
      sendJson(res, result.status, result.body);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  const siteJobsMatch = urlPath.match(/^\/api\/site\/([^/]+)\/jobs$/);
  if (siteJobsMatch && req.method === "GET") {
    try {
      const site_id = decodeURIComponent(siteJobsMatch[1]);
      const result = await trubaseGetSiteJobs({ site: site_id });
      sendJson(res, result.status, result.body);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  const siteGetMatch = urlPath.match(/^\/api\/site\/([^/]+)$/);
  if (siteGetMatch && req.method === "GET") {
    try {
      const site_id = decodeURIComponent(siteGetMatch[1]);
      const result = await trubaseGetSite({ site: site_id });
      sendJson(res, result.status, result.body);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (urlPath === "/api/jobs/add-note" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = await trubaseAddJobNote(body);
      sendJson(res, result.status, result.body);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (urlPath === "/api/site-lookup" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = await trubaseSiteLookup(body);
      sendJson(res, result.status, result.body);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  serveStatic(req, res);
});

server.listen(PORT, () => {
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const hasTruBase = Boolean(process.env.TN_API_KEY);
  console.log(`TruBase Voice Demo — http://localhost:${PORT}`);
  if (!hasOpenAI) {
    console.warn("Warning: OPENAI_API_KEY not set in .env.local");
  }
  if (!hasTruBase) {
    console.warn("Warning: TN_API_KEY not set — siteLookup tool will fail");
  }
});
