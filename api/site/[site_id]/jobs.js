import { trubaseGetSiteJobs } from "../../../lib/trubase-get-site-jobs.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const site = req.query?.site_id;
  if (!site) {
    return res.status(400).json({ error: "site is required" });
  }

  const result = await trubaseGetSiteJobs({ site });
  return res.status(result.status).json(result.body);
}
