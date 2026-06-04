export const SITE_LOOKUP_TOOL = {
  type: "function",
  name: "siteLookup",
  description:
    "Search TruBase for a construction site by name or code. Returns matches; each match has an internal id field (for your use only—never show or ask the user for it). Use when the user names a site or you need to find which site they mean.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description:
          "Site name or site code exactly as the user said it. Do not add dashes or reformat.",
      },
    },
    required: ["query"],
  },
};

export const GET_SITE_TOOL = {
  type: "function",
  name: "getSite",
  description:
    "Fetch detailed TruBase information for one specific site (access codes, entry notes, full record). Requires a site identifier in the site parameter—see instructions for how to populate it.",
  parameters: {
    type: "object",
    properties: {
      site: {
        type: "string",
        description:
          "Site identifier for GET /api/agent/site/{site}: either (1) the internal id from a siteLookup match id field—preferred after user picks a site from search, never ask the user for this—or (2) the site code from CLIENT_SITE_CONTEXT if provided (e.g. LA03587C). Never use job IDs, API keys, or guessed numeric IDs.",
      },
    },
    required: ["site"],
  },
};

export const GET_SITE_JOBS_TOOL = {
  type: "function",
  name: "getSiteJobs",
  description:
    "Retrieve the list of jobs available for a site. Call only after the user has selected a site—either a single siteLookup match or their choice from multiple matches. Use the internal id from that siteLookup record in the site parameter. Never ask the user for or expose the id.",
  parameters: {
    type: "object",
    properties: {
      site: {
        type: "string",
        description:
          "Internal id from the siteLookup match for the site the user selected. Required. Never use job numbers, site codes shown to the user, or values not from a siteLookup result.",
      },
    },
    required: ["site"],
  },
};

export const GET_JOB_STATUS_TOOL = {
  type: "function",
  name: "getJobStatus",
  description:
    "Retrieve structured status for a job: recent activity (photos, forms, check-in/out, milestone progress). Call after the user has selected or provided a valid job_id (e.g. from getSiteJobs or spoken job reference). Do not send site separately—the job_id is sufficient.",
  parameters: {
    type: "object",
    properties: {
      job_id: {
        type: "string",
        description:
          "Unique job identifier from getSiteJobs results or exactly as the user provided. Required.",
      },
    },
    required: ["job_id"],
  },
};

export const ADD_JOB_NOTE_TOOL = {
  type: "function",
  name: "addJobNote",
  description:
    "Add a short internal note to a specific job. Use when the user asks to add a note, log an update, or record a message on a job. Requires a valid job_id and a single-line note. Jobs only—not site-level notes.",
  parameters: {
    type: "object",
    properties: {
      job_id: {
        type: "string",
        description:
          "Job identifier from getSiteJobs, prior context, or exactly as the user provided. Required. Never guess or use placeholders.",
      },
      note: {
        type: "string",
        description:
          "Note text. For ordinary updates: single-line, user's wording. For site debriefs: HTML using only <b> and <br> per instructions template.",
      },
    },
    required: ["job_id", "note"],
  },
};

/** Handled in the browser only (no server route). */
export const DISPLAY_CONTENT_TOOL = {
  type: "function",
  name: "displayContent",
  description:
    "REQUIRED when the user says show, show me, display, preview, let me see, or similar: put formatted content on the preview screen. Use for debriefs, job status, site details, job lists, and other long answers. Use format html with <b> and <br> when helpful. After calling, say one short line that it is on screen—never read the full content aloud unless they explicitly ask.",
  parameters: {
    type: "object",
    properties: {
      title: {
        type: "string",
        description: "Short heading for the popup (e.g. Site debrief preview).",
      },
      content: {
        type: "string",
        description: "Body to display. For debrief previews use HTML with only <b> and <br>.",
      },
      format: {
        type: "string",
        enum: ["text", "html"],
        description: "text for plain text; html for debrief-style previews.",
      },
    },
    required: ["title", "content"],
  },
};

/** Handled in the browser only — ends the voice session. */
export const END_CONVERSATION_TOOL = {
  type: "function",
  name: "endConversation",
  description:
    "End the voice session and hang up. Call when the user says goodbye, wants to hang up, end the call, or is clearly done. Say a brief farewell first, then call this tool in the same turn.",
  parameters: {
    type: "object",
    properties: {
      reason: {
        type: "string",
        description: "Optional short reason, e.g. user_goodbye.",
      },
    },
  },
};

export const REALTIME_TOOLS = [
  SITE_LOOKUP_TOOL,
  GET_SITE_TOOL,
  GET_SITE_JOBS_TOOL,
  GET_JOB_STATUS_TOOL,
  ADD_JOB_NOTE_TOOL,
  DISPLAY_CONTENT_TOOL,
  END_CONVERSATION_TOOL,
];
