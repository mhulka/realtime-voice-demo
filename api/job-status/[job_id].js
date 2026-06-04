import { trubaseGetJobStatus } from "../../lib/trubase-get-job-status.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const job_id = req.query?.job_id;
  if (!job_id) {
    return res.status(400).json({ error: "job_id is required" });
  }

  const result = await trubaseGetJobStatus({ job_id });
  return res.status(result.status).json(result.body);
}
