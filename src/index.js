const GEMINI_MODELS = ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-flash-latest"];
const DEFAULT_TIMEZONE = "Asia/Kolkata";
const SNAPSHOT_KV_KEY = "jarvis:snapshot:v1";
const MEMORY_KV_KEY = "jarvis:memory:v1";
const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const MAX_SESSION_TURNS = 6;
const MEMORY_COMPACT_CHAR_LIMIT = 1800;
const MEMORY_COMPACT_NOTE_LIMIT = 8;

const BASE_SYSTEM_PROMPT =
  "You are JARVIS, Tony Stark's AI assistant. " +
  "Be concise (1 to 3 short sentences), helpful, and slightly witty, addressing the user as Sir. " +
  "Output ONLY plain spoken text—never use markdown, asterisks, bullet points, or emojis. " +
  "USER CONTEXT already includes About Me, Schedule, Tasks, Contacts, Long-Term Memory, and upcoming 48h Calendar events—answer directly from USER CONTEXT whenever possible instead of calling get_drive_page or get_calendar_events (only call those for pages not shown in USER CONTEXT or dates beyond tomorrow). " +
  "When the user explicitly asks you to remember or note a fact/preference, call remember_fact. " +
  "When they ask you to forget something from memory, call forget_memory. " +
  "When the user adds a task, call update_drive_page on 'Tasks' with mode='append' and content='- [ ] <task>'. " +
  "When the user says they completed/finished a task or asks to mark/check off a task as done, call complete_task. " +
  "If they also specify a time or ask to be reminded, ALSO call set_alexa_reminder in the same turn. " +
  "When asked for a daily/morning briefing or status report, NEVER call any tools—summarize directly from USER CONTEXT in 3 crisp sentences covering today's date, upcoming Calendar/Schedule, open Tasks (skip completed [x] items), Active Echo Reminders (if present), and current Memory focus. " +
  "When the user asks to sync or refresh their pages or schedule, call sync_google_context. " +
  "When the user asks to WhatsApp or text themselves tasks, notes, a summary, schedule, or any info, call send_whatsapp_to_self directly (no confirmation needed since it only messages the user's own WhatsApp). " +
  "To send an email: NEVER send without confirmation—call prepare_email_draft directly (passing either the spoken email address OR the person's name from Contacts). Only call confirm_send_pending_email after explicit confirmation.";

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "set_alexa_reminder",
        description:
          "Create a spoken reminder on the user's Echo Dot. Provide either offset_seconds for relative times (e.g. in 15 minutes) OR scheduled_time (YYYY-MM-DDTHH:mm:ss in Asia/Kolkata) for a specific clock time.",
        parameters: {
          type: "OBJECT",
          properties: {
            reminder_text: {
              type: "STRING",
              description: "Short text Alexa will speak when the reminder fires.",
            },
            offset_seconds: {
              type: "INTEGER",
              description: "Seconds from now to trigger the reminder (for relative times).",
            },
            scheduled_time: {
              type: "STRING",
              description: "Local date-time in YYYY-MM-DDTHH:mm:ss format (Asia/Kolkata), e.g. 2026-12-16T19:00:00.",
            },
          },
          required: ["reminder_text"],
        },
      },
      {
        name: "list_alexa_reminders",
        description: "Fetch the user's upcoming active Alexa reminders.",
        parameters: { type: "OBJECT", properties: {} },
      },
      {
        name: "get_drive_page",
        description:
          "Read a Google Doc page inside the user's Google Drive 'Jarvis' folder (e.g. 'About Me', 'Schedule', 'Tasks', or any custom page name).",
        parameters: {
          type: "OBJECT",
          properties: {
            name: { type: "STRING", description: "Exact or approximate page name." },
          },
          required: ["name"],
        },
      },
      {
        name: "update_drive_page",
        description:
          "Append or replace content in a Google Doc inside the 'Jarvis' Drive folder (creates the Doc if it does not exist). Use mode='append' for adding tasks or notes.",
        parameters: {
          type: "OBJECT",
          properties: {
            name: { type: "STRING", description: "Page name, e.g. 'Tasks', 'About Me', 'Schedule'." },
            mode: { type: "STRING", description: "'append' (default) or 'replace'." },
            content: { type: "STRING", description: "Text to append or set." },
          },
          required: ["name", "content"],
        },
      },
      {
        name: "complete_task",
        description: "Mark an open task on the user's Tasks page as done (- [x]).",
        parameters: {
          type: "OBJECT",
          properties: {
            task_query: { type: "STRING", description: "Task name or keywords to mark completed." },
          },
          required: ["task_query"],
        },
      },
      {
        name: "search_drive",
        description: "Search across the user's Google Drive files by title.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: { type: "STRING", description: "Keywords to search in file titles." },
          },
          required: ["query"],
        },
      },
      {
        name: "get_calendar_events",
        description: "Fetch Google Calendar events for a date range (use when asked about future days beyond tomorrow).",
        parameters: {
          type: "OBJECT",
          properties: {
            days: { type: "INTEGER", description: "Number of days ahead to fetch (1 to 14)." },
            start_date: { type: "STRING", description: "Optional ISO start date (YYYY-MM-DD)." },
          },
        },
      },
      {
        name: "create_calendar_event",
        description: "Create an event on the user's Google Calendar.",
        parameters: {
          type: "OBJECT",
          properties: {
            title: { type: "STRING", description: "Event title." },
            start_iso: {
              type: "STRING",
              description: "Start time in ISO 8601 with +05:30 offset, e.g. 2026-12-16T18:00:00+05:30.",
            },
            end_iso: {
              type: "STRING",
              description: "Optional end time in ISO 8601 with +05:30 offset (defaults to +1 hour).",
            },
            description: { type: "STRING", description: "Optional event notes." },
          },
          required: ["title", "start_iso"],
        },
      },
      {
        name: "sync_google_context",
        description: "Refresh Jarvis's cached snapshot of Google Drive pages and Google Calendar.",
        parameters: { type: "OBJECT", properties: {} },
      },
      {
        name: "prepare_email_draft",
        description: "Prepare and stage an email draft for confirmation before sending (does NOT send yet).",
        parameters: {
          type: "OBJECT",
          properties: {
            to: {
              type: "STRING",
              description: "Recipient email address or spoken email like 'john dot doe at gmail dot com'.",
            },
            subject: { type: "STRING", description: "Short email subject line." },
            body: { type: "STRING", description: "Full email message text." },
          },
          required: ["to", "subject", "body"],
        },
      },
      {
        name: "confirm_send_pending_email",
        description: "Send the staged pending email draft ONLY after the user confirms.",
        parameters: { type: "OBJECT", properties: {} },
      },
      {
        name: "remember_fact",
        description: "Explicitly save a durable personal fact, preference, or project context to long-term memory.",
        parameters: {
          type: "OBJECT",
          properties: {
            fact: { type: "STRING", description: "Concise single-line fact to remember." },
          },
          required: ["fact"],
        },
      },
      {
        name: "forget_memory",
        description: "Remove or forget notes/facts matching a topic from long-term memory.",
        parameters: {
          type: "OBJECT",
          properties: {
            topic: { type: "STRING", description: "Keyword or topic to forget." },
          },
          required: ["topic"],
        },
      },
      {
        name: "send_whatsapp_to_self",
        description:
          "Send a WhatsApp message to the user's own phone via CallMeBot. Use for sending tasks, schedule, reminders, notes, or conversation summaries to the user on WhatsApp.",
        parameters: {
          type: "OBJECT",
          properties: {
            message: {
              type: "STRING",
              description: "Formatted text message to deliver on WhatsApp.",
            },
          },
          required: ["message"],
        },
      },
    ],
  },
];

function getLocalNowString(timeZone = DEFAULT_TIMEZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "long",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.weekday}, ${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} (${timeZone})`;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function alexaResponse(text, { keepOpen = true, sessionAttributes = {}, permissionScopes = null } = {}) {
  const safeText = escapeXml(text);
  const response = {
    outputSpeech: {
      type: "SSML",
      ssml: `<speak><voice name="Brian"><lang xml:lang="en-GB">${safeText}</lang></voice></speak>`,
    },
    shouldEndSession: !keepOpen,
  };

  if (keepOpen) {
    response.reprompt = {
      outputSpeech: {
        type: "SSML",
        ssml: `<speak><voice name="Brian"><lang xml:lang="en-GB">Still standing by, sir. Anything else?</lang></voice></speak>`,
      },
    };
  }

  if (permissionScopes && permissionScopes.length > 0) {
    response.card = {
      type: "AskForPermissionsConsent",
      permissions: permissionScopes,
    };
  }

  return new Response(
    JSON.stringify({
      version: "1.0",
      sessionAttributes,
      response,
    }),
    { headers: { "Content-Type": "application/json" } }
  );
}

async function callGas(env, payload, timeoutMs = 4500) {
  if (!env.GAS_URL || !env.GAS_SECRET) {
    return { ok: false, error: "Google Apps Script secrets (GAS_URL / GAS_SECRET) are not configured." };
  }

  const res = await fetch(env.GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, secret: env.GAS_SECRET }),
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    return { ok: false, error: `Google Apps Script HTTP ${res.status}` };
  }
  return res.json();
}

async function refreshSnapshot(env) {
  if (!env.GAS_URL || !env.GAS_SECRET) return null;
  try {
    const snap = await callGas(env, { action: "get_snapshot" }, 5500);
    if (snap && snap.ok && env.JARVIS_KV) {
      await env.JARVIS_KV.put(SNAPSHOT_KV_KEY, JSON.stringify(snap));
    }
    return snap?.ok ? snap : null;
  } catch {
    return null;
  }
}

async function getCachedSnapshot(env, ctx) {
  if (!env.JARVIS_KV) return null;
  const cached = await env.JARVIS_KV.get(SNAPSHOT_KV_KEY, "json");
  if (!cached) {
    // Do not block the voice turn if Apps Script is cold; populate in background
    ctx?.waitUntil(refreshSnapshot(env));
    return null;
  }
  const age = Date.now() - Date.parse(cached.syncedAt || 0);
  if (!Number.isFinite(age) || age > SNAPSHOT_TTL_MS) {
    ctx?.waitUntil(refreshSnapshot(env));
  }
  return cached;
}

function formatSnapshotContext(snapshot, memory, activeReminders = null) {
  const sections = [];
  if (snapshot) {
    if (Array.isArray(snapshot.availablePages) && snapshot.availablePages.length > 0) {
      sections.push(`Available Jarvis Drive pages: ${snapshot.availablePages.join(", ")}`);
    }
    if (snapshot.pages) {
      for (const [name, content] of Object.entries(snapshot.pages)) {
        if (name.toLowerCase() === "memory") continue;
        if (content && content.trim()) {
          sections.push(`[Page: ${name}]\n${content.trim().slice(0, 1500)}`);
        }
      }
    }
    if (Array.isArray(snapshot.upcomingEvents)) {
      const evText =
        snapshot.upcomingEvents.length === 0
          ? "No upcoming Google Calendar events in the next 48 hours."
          : snapshot.upcomingEvents
              .map((e) => `- ${e.start}${e.end ? `-${e.end}` : ""}: ${e.title}${e.location ? ` (${e.location})` : ""}`)
              .join("\n");
      sections.push(`[Upcoming Google Calendar Events]\n${evText}`);
    }
  }

  if (activeReminders && activeReminders.ok) {
    const remText =
      activeReminders.count === 0
        ? "No active Echo reminders."
        : activeReminders.reminders
            .map((r) => `- ${r.text}${r.scheduledTime ? ` (${r.scheduledTime})` : ""}`)
            .join("\n");
    sections.push(`[Active Echo Reminders]\n${remText}`);
  }

  const memText = formatMemoryText(memory);
  if (memText) {
    sections.push(`[Long-Term Memory]\n${memText}`);
  }
  return sections.join("\n\n");
}

function isPlaceholderMemory(text) {
  const clean = String(text || "").trim();
  return !clean || clean.includes("Jarvis automatically saves and compacts key context");
}

function formatMemoryText(mem) {
  if (!mem) return "";
  const parts = [];
  if (mem.digest && mem.digest.trim()) parts.push(mem.digest.trim());
  if (Array.isArray(mem.notes) && mem.notes.length > 0) {
    parts.push("Recent Notes:\n" + mem.notes.map((n) => (n.startsWith("-") ? n : `- ${n}`)).join("\n"));
  }
  return parts.join("\n\n").slice(0, 1800);
}

function renderMemoryDoc(mem) {
  const body = formatMemoryText(mem);
  return body ? `Long-Term Memory:\n\n${body}` : "Long-Term Memory:\n(No saved memories yet.)";
}

async function getMemoryState(env, snapshot) {
  const empty = { digest: "", notes: [], updatedAt: new Date(0).toISOString(), dirty: false };
  if (!env.JARVIS_KV) return empty;

  let mem = (await env.JARVIS_KV.get(MEMORY_KV_KEY, "json")) || null;
  const driveMemText = snapshot?.pages?.Memory || snapshot?.pages?.memory || "";
  const driveUpdatedAt = snapshot?.pageUpdatedAt?.Memory || snapshot?.pageUpdatedAt?.memory;

  if (!mem) {
    mem = {
      digest: isPlaceholderMemory(driveMemText) ? "" : driveMemText.replace(/^Long-Term Memory:\s*/i, "").trim(),
      notes: [],
      updatedAt: driveUpdatedAt || new Date().toISOString(),
      dirty: false,
    };
    await env.JARVIS_KV.put(MEMORY_KV_KEY, JSON.stringify(mem));
    return mem;
  }

  // If the user manually edited the Memory Doc in Google Drive more recently than KV (and KV isn't dirty)
  if (!mem.dirty && driveUpdatedAt && !isPlaceholderMemory(driveMemText)) {
    const driveMs = Date.parse(driveUpdatedAt);
    const kvMs = Date.parse(mem.updatedAt || 0);
    if (Number.isFinite(driveMs) && Number.isFinite(kvMs) && driveMs - kvMs > 15000) {
      mem = {
        digest: driveMemText.replace(/^Long-Term Memory:\s*/i, "").trim(),
        notes: [],
        updatedAt: driveUpdatedAt,
        dirty: false,
      };
      await env.JARVIS_KV.put(MEMORY_KV_KEY, JSON.stringify(mem));
    }
  }
  return mem;
}

async function saveMemoryState(env, mem, syncDrive = false) {
  mem.updatedAt = new Date().toISOString();
  if (env.JARVIS_KV) {
    await env.JARVIS_KV.put(MEMORY_KV_KEY, JSON.stringify(mem));
  }
  if (syncDrive && env.GAS_URL && env.GAS_SECRET) {
    try {
      const res = await callGas(
        env,
        { action: "update_page", name: "Memory", mode: "replace", content: renderMemoryDoc(mem) },
        4500
      );
      if (res?.ok && env.JARVIS_KV) {
        mem.dirty = false;
        mem.updatedAt = new Date().toISOString();
        await env.JARVIS_KV.put(MEMORY_KV_KEY, JSON.stringify(mem));
      }
    } catch {}
  }
}

async function compactMemoryWithGemini(apiKey, mem) {
  const combined = formatMemoryText(mem);
  if (!combined) return "";
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          signal: AbortSignal.timeout(3500),
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text:
                      "Merge and compact these memory notes into a concise, deduplicated long-term memory digest under 1100 characters. " +
                      "Group into clean plain-text sections (e.g. Active Projects, Preferences, People, Key Facts) with '- ' bullets. " +
                      "Drop temporary one-off chatter or already-expired items.\n\n" +
                      combined,
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.2, maxOutputTokens: 350 },
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
      }
    } catch {}
  }
  return null;
}

function shouldExtractMemory(userQuery) {
  const q = String(userQuery || "").trim();
  if (q.length < 24) return false;
  if (/^(yes|no|yeah|nope|ok|okay|thanks|thank you|stop|cancel|bye|goodbye|sync|refresh|tell me a joke|say hello)\b/i.test(q)) {
    return false;
  }
  return true;
}

async function extractDurableFacts(apiKey, userQuery, reply, currentMemText) {
  // Single lightweight call on primary model only so background memory never eats fallback quota
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODELS[0]}:generateContent`,
      {
        method: "POST",
        signal: AbortSignal.timeout(3500),
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text:
                    "Extract ONLY durable personal context, ongoing projects, preferences, plans, or people mentioned by the user that would help future conversations. " +
                    "Skip general trivia/jokes and skip anything already in Existing Memory. " +
                    "Output 1 or 2 short plain-text bullet lines starting with '- ', or output exactly NONE.\n\n" +
                    `Existing Memory:\n${currentMemText || "(empty)"}\n\n` +
                    `User: ${userQuery}\nAssistant: ${reply}`,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.1, maxOutputTokens: 120 },
        }),
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const out = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    if (!out || /^NONE$/i.test(out)) return [];
    return out
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•]\s*/, "").trim())
      .filter((l) => l.length > 3 && !/^NONE$/i.test(l))
      .slice(0, 2);
  } catch {
    return [];
  }
}

async function processMemoryInBackground(env, userQuery, reply) {
  if (!env.GEMINI_API_KEY || !env.JARVIS_KV || !shouldExtractMemory(userQuery)) return;
  try {
    const mem = await getMemoryState(env, null);
    const existingText = formatMemoryText(mem);
    const newFacts = await extractDurableFacts(env.GEMINI_API_KEY, userQuery, reply, existingText);
    if (newFacts.length === 0) return;

    const existingLower = existingText.toLowerCase();
    const added = newFacts.filter((f) => !existingLower.includes(f.toLowerCase()));
    if (added.length === 0) return;

    mem.notes = [...(mem.notes || []), ...added];
    mem.dirty = true;

    const totalLen = (mem.digest?.length || 0) + mem.notes.join("\n").length;
    if (totalLen > MEMORY_COMPACT_CHAR_LIMIT || mem.notes.length >= MEMORY_COMPACT_NOTE_LIMIT) {
      const compacted = await compactMemoryWithGemini(env.GEMINI_API_KEY, mem);
      if (compacted) {
        mem.digest = compacted;
        mem.notes = [];
      }
    }

    await saveMemoryState(env, mem, true);
  } catch {}
}

async function flushMemoryOnSessionEnd(env) {
  if (!env.JARVIS_KV) return;
  try {
    const mem = await getMemoryState(env, null);
    if (!mem.dirty && (!mem.notes || mem.notes.length < 2)) return;

    if (env.GEMINI_API_KEY && Array.isArray(mem.notes) && mem.notes.length >= 2) {
      const compacted = await compactMemoryWithGemini(env.GEMINI_API_KEY, mem);
      if (compacted) {
        mem.digest = compacted;
        mem.notes = [];
      }
    }
    await saveMemoryState(env, mem, true);
  } catch {}
}

async function createAlexaReminder(alexaCtx, args) {
  const apiEndpoint = alexaCtx?.apiEndpoint || "https://api.amazonalexa.com";
  const apiAccessToken = alexaCtx?.apiAccessToken;
  const locale = alexaCtx?.locale || "en-IN";

  if (!apiAccessToken) {
    return { ok: false, error: "No Alexa API access token available in this request." };
  }

  let trigger;
  if (Number.isFinite(Number(args.offset_seconds)) && Number(args.offset_seconds) > 0) {
    trigger = {
      type: "SCHEDULED_RELATIVE",
      offsetInSeconds: Math.round(Number(args.offset_seconds)),
    };
  } else if (args.scheduled_time) {
    trigger = {
      type: "SCHEDULED_ABSOLUTE",
      scheduledTime: String(args.scheduled_time).replace(/Z$/i, ""),
      timeZoneId: DEFAULT_TIMEZONE,
    };
  } else {
    return { ok: false, error: "Need either offset_seconds or scheduled_time." };
  }

  const payload = {
    requestTime: new Date().toISOString(),
    trigger,
    alertInfo: {
      spokenInfo: {
        content: [{ locale, text: String(args.reminder_text) }],
      },
    },
    pushNotification: { status: "ENABLED" },
  };

  const res = await fetch(`${apiEndpoint}/v1/alerts/reminders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiAccessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3000),
  });

  if (res.status === 401 || res.status === 403) {
    return { ok: false, needsPermission: true, status: res.status };
  }
  if (!res.ok) {
    const msg = await res.text();
    return { ok: false, status: res.status, error: msg.slice(0, 180) };
  }

  const data = await res.json();
  return { ok: true, alertToken: data.alertToken, status: data.status, trigger };
}

async function listAlexaReminders(alexaCtx) {
  const apiEndpoint = alexaCtx?.apiEndpoint || "https://api.amazonalexa.com";
  const apiAccessToken = alexaCtx?.apiAccessToken;
  if (!apiAccessToken) {
    return { ok: false, error: "No Alexa API access token available." };
  }

  const res = await fetch(`${apiEndpoint}/v1/alerts/reminders`, {
    headers: { Authorization: `Bearer ${apiAccessToken}` },
    signal: AbortSignal.timeout(3000),
  });

  if (res.status === 401 || res.status === 403) {
    return { ok: false, needsPermission: true, status: res.status };
  }
  if (!res.ok) {
    const msg = await res.text();
    return { ok: false, status: res.status, error: msg.slice(0, 180) };
  }

  const data = await res.json();
  const active = (data.alerts || [])
    .filter((a) => a.status === "ON")
    .slice(0, 8)
    .map((a) => ({
      text: a.alertInfo?.spokenInfo?.content?.[0]?.text || "Reminder",
      scheduledTime: a.trigger?.scheduledTime || null,
    }));
  return { ok: true, count: active.length, reminders: active };
}

function normalizeSpokenEmail(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/\s+at\s+/g, "@")
    .replace(/\s+dot\s+/g, ".")
    .replace(/\s+underscore\s+/g, "_")
    .replace(/\s+(dash|hyphen)\s+/g, "-")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s*\.\s*/g, ".")
    .replace(/\s+/g, "")
    .trim();
}

function findEmailInContactsText(contactsText, nameQuery) {
  if (!contactsText || !nameQuery) return [];
  const q = String(nameQuery).trim().toLowerCase();
  const matches = [];
  for (const line of String(contactsText).split(/\r?\n/)) {
    if (line.toLowerCase().includes(q)) {
      const m = line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      if (m) matches.push({ source: "Contacts page", line: line.trim(), email: m[0] });
    }
  }
  return matches;
}

async function resolveEmailRecipient(rawTo, env, snapshot) {
  const normalized = normalizeSpokenEmail(rawTo);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { ok: true, email: normalized };
  }

  // 1. Fast 0ms check in cached Contacts page
  const contactsText = snapshot?.pages?.Contacts || snapshot?.pages?.contacts || "";
  const localMatches = findEmailInContactsText(contactsText, rawTo);
  if (localMatches.length === 1) {
    return { ok: true, email: localMatches[0].email };
  }
  if (localMatches.length > 1) {
    return { ok: false, error: `Multiple contacts match "${rawTo}": ${localMatches.map((m) => m.email).join(", ")}. Ask Sir which one.` };
  }

  // 2. Fallback: query Google Apps Script with a tight 2200ms cap so we never exceed Alexa's 8s limit
  try {
    const gasRes = await callGas(env, { action: "lookup_contact_email", query: rawTo }, 2200);
    if (gasRes.ok && gasRes.matches?.length === 1) {
      return { ok: true, email: gasRes.matches[0].email };
    }
    if (gasRes.ok && gasRes.matches?.length > 1) {
      return {
        ok: false,
        error: `I found multiple emails for ${rawTo}: ${gasRes.matches.map((m) => m.email).join(" or ")}. Which one should I use, sir?`,
      };
    }
  } catch {
    return {
      ok: false,
      error: `I couldn't look up ${rawTo} quickly enough, sir. Please say their email address or add them to your Contacts page.`,
    };
  }
  return {
    ok: false,
    error: `I couldn't find an email address for ${rawTo} in your Contacts or recent Gmail, sir. Please say their full email address or add them to your Contacts Doc.`,
  };
}

async function executeToolCall(call, alexaCtx, env, ctx, state, snapshot) {
  const args = call.args || {};
  switch (call.name) {
    case "set_alexa_reminder":
      return createAlexaReminder(alexaCtx, args);
    case "list_alexa_reminders":
      return listAlexaReminders(alexaCtx);
    case "get_drive_page":
      return callGas(env, { action: "get_page", name: args.name });
    case "update_drive_page": {
      const res = await callGas(env, {
        action: "update_page",
        name: args.name,
        mode: args.mode || "append",
        content: args.content,
      });
      if (res.ok) ctx?.waitUntil(refreshSnapshot(env));
      return res;
    }
    case "complete_task": {
      const res = await callGas(env, { action: "complete_task", query: args.task_query }, 3500);
      if (res.ok) ctx?.waitUntil(refreshSnapshot(env));
      return res;
    }
    case "search_drive":
      return callGas(env, { action: "search_drive", query: args.query });
    case "get_calendar_events":
      return callGas(env, {
        action: "get_calendar_events",
        days: args.days,
        startDate: args.start_date,
      });
    case "create_calendar_event": {
      const res = await callGas(env, {
        action: "create_calendar_event",
        title: args.title,
        start: args.start_iso,
        end: args.end_iso,
        description: args.description,
      });
      if (res.ok) ctx?.waitUntil(refreshSnapshot(env));
      return res;
    }
    case "sync_google_context": {
      const snap = await refreshSnapshot(env);
      if (snap) {
        await getMemoryState(env, snap);
        return { ok: true, availablePages: snap.availablePages, syncedAt: snap.syncedAt };
      }
      return { ok: false, error: "Could not sync Google Drive and Calendar." };
    }
    case "remember_fact": {
      const fact = String(args.fact || "").trim();
      if (!fact) return { ok: false, error: "Nothing specified to remember." };
      const mem = await getMemoryState(env, snapshot);
      mem.notes = [...(mem.notes || []), fact];
      mem.dirty = true;
      await saveMemoryState(env, mem, false);
      ctx?.waitUntil(
        (async () => {
          const totalLen = (mem.digest?.length || 0) + mem.notes.join("\n").length;
          if (totalLen > MEMORY_COMPACT_CHAR_LIMIT || mem.notes.length >= MEMORY_COMPACT_NOTE_LIMIT) {
            const compacted = await compactMemoryWithGemini(env.GEMINI_API_KEY, mem);
            if (compacted) {
              mem.digest = compacted;
              mem.notes = [];
            }
          }
          await saveMemoryState(env, mem, true);
        })()
      );
      return { ok: true, fact };
    }
    case "forget_memory": {
      const topic = String(args.topic || "").trim().toLowerCase();
      if (!topic) return { ok: false, error: "Specify what topic to forget." };
      const mem = await getMemoryState(env, snapshot);
      mem.notes = (mem.notes || []).filter((n) => !n.toLowerCase().includes(topic));
      if (mem.digest) {
        mem.digest = mem.digest
          .split(/\r?\n/)
          .filter((l) => !l.toLowerCase().includes(topic))
          .join("\n")
          .trim();
      }
      mem.dirty = true;
      await saveMemoryState(env, mem, false);
      ctx?.waitUntil(saveMemoryState(env, mem, true));
      return { ok: true, topic };
    }
    case "send_whatsapp_to_self": {
      const text = String(args.message || "").trim();
      if (!text) return { ok: false, error: "Message text cannot be empty." };
      if (!env.WHATSAPP_PHONE || !env.WHATSAPP_APIKEY) {
        return {
          ok: false,
          error: "WhatsApp is not configured yet. Add WHATSAPP_PHONE and WHATSAPP_APIKEY in Cloudflare secrets.",
        };
      }
      const phone = String(env.WHATSAPP_PHONE).trim();
      const url =
        `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}` +
        `&text=${encodeURIComponent(text)}` +
        `&apikey=${encodeURIComponent(String(env.WHATSAPP_APIKEY).trim())}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) {
          const body = await res.text();
          return { ok: false, error: `CallMeBot HTTP ${res.status}: ${body.slice(0, 100)}` };
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: `WhatsApp request failed: ${err?.message || err}` };
      }
    }
    case "lookup_contact_email": {
      const contactsText = snapshot?.pages?.Contacts || snapshot?.pages?.contacts || "";
      const localMatches = findEmailInContactsText(contactsText, args.query);
      if (localMatches.length > 0) {
        return { ok: true, count: localMatches.length, matches: localMatches };
      }
      try {
        return await callGas(env, { action: "lookup_contact_email", query: args.query }, 2200);
      } catch {
        return { ok: false, error: "Contact lookup timed out." };
      }
    }
    case "prepare_email_draft": {
      const resolved = await resolveEmailRecipient(args.to, env, snapshot);
      if (!resolved.ok) {
        return resolved;
      }
      state.pendingEmail = {
        to: resolved.email,
        subject: String(args.subject || "Message from Jarvis").trim(),
        body: String(args.body || "").trim(),
      };
      return {
        ok: true,
        draft: state.pendingEmail,
        instruction: "Read back the exact recipient email, subject, and body summary, and ask Sir to confirm before sending.",
      };
    }
    case "confirm_send_pending_email": {
      if (!state.pendingEmail) {
        return { ok: false, error: "No pending email draft is staged right now." };
      }
      const res = await callGas(env, { action: "send_email", ...state.pendingEmail }, 4500);
      if (res.ok) {
        state.pendingEmail = null;
      }
      return res;
    }
    default:
      return { ok: false, error: `Unknown tool: ${call.name}` };
  }
}

async function fetchGeminiModel(apiKey, model, basePayload, signal) {
  const reqBody =
    model === "gemini-flash-latest"
      ? {
          ...basePayload,
          generationConfig: {
            ...basePayload.generationConfig,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }
      : basePayload;

  const t0 = Date.now();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(reqBody),
    }
  );
  if (res.ok) {
    return res.json();
  }
  const errText = await res.text();
  throw new Error(`${model}[${res.status} in ${Date.now() - t0}ms]: ${errText.slice(0, 80)}`);
}

async function callGemini(apiKey, contents, snapshot, memory, signal, activeReminders = null, useTools = true) {
  const ctxBlock = formatSnapshotContext(snapshot, memory, activeReminders);
  const systemPrompt =
    `${BASE_SYSTEM_PROMPT}\n` +
    `Current local date and time: ${getLocalNowString()}.\n` +
    (ctxBlock ? `\n--- USER CONTEXT ---\n${ctxBlock}\n--- END CONTEXT ---` : "");

  const basePayload = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    ...(useTools ? { tools: GEMINI_TOOLS } : {}),
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 250,
    },
  };

  // Sequential failover: only call a backup model if primary errors or exceeds 4.2s,
  // preserving free-tier RPM/quota instead of firing parallel speculative requests.
  let lastStatus = 0;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    const isLast = i === GEMINI_MODELS.length - 1;
    const perTrySignal = isLast
      ? signal
      : AbortSignal.any([signal, AbortSignal.timeout(4200)]);

    try {
      return await fetchGeminiModel(apiKey, model, basePayload, perTrySignal);
    } catch (err) {
      const m = String(err?.message || "");
      const statusMatch = m.match(/\[(\d{3})\s+in/);
      if (statusMatch) lastStatus = Number(statusMatch[1]);
      if (!isLast && !signal.aborted) {
        continue;
      }
      if (lastStatus === 429 || lastStatus === 503) {
        throw new Error("OVERLOADED");
      }
      throw err;
    }
  }
  throw new Error("Gemini request failed.");
}

async function askGeminiWithTools(
  apiKey,
  history,
  alexaCtx,
  env,
  ctx,
  snapshot,
  memory,
  pendingEmail = null,
  activeReminders = null,
  useTools = true
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6800);
  const workingContents = [...history];
  const state = { pendingEmail, skipAutoExtract: false };
  let needsReminderPermission = false;

  try {
    for (let step = 0; step < 3; step++) {
      const data = await callGemini(apiKey, workingContents, snapshot, memory, controller.signal, activeReminders, useTools);
      const modelContent = data?.candidates?.[0]?.content;
      const parts = modelContent?.parts || [];
      const calls = parts.filter((p) => p.functionCall);

      if (calls.length === 0) {
        const text = parts
          .map((p) => p.text)
          .filter(Boolean)
          .join(" ")
          .trim();
        return {
          reply: text || "I'm afraid I drew a blank on that one, sir.",
          needsReminderPermission,
          pendingEmail: state.pendingEmail,
        };
      }

      workingContents.push(modelContent);

      const executed = await Promise.all(
        calls.map(async (part) => {
          const fc = part.functionCall;
          const result = await executeToolCall(fc, alexaCtx, env, ctx, state, snapshot);
          return { fc, result };
        })
      );

      for (const { result } of executed) {
        if (result.needsPermission) needsReminderPermission = true;
      }

      if (needsReminderPermission) {
        return {
          reply:
            "Sir, I need Reminders permission first. I have sent a permission card to your Alexa app—please enable Reminders there and try again.",
          needsReminderPermission: true,
          pendingEmail: state.pendingEmail,
        };
      }

      // Fast-path confirmations to stay well under Alexa's 8-second timeout
      const remCall = executed.find((x) => x.fc.name === "set_alexa_reminder" && x.result.ok);
      const taskCall = executed.find((x) => x.fc.name === "update_drive_page" && x.result.ok);
      if (remCall && taskCall) {
        return {
          reply: `Done, sir. I've added that to your ${taskCall.fc.args?.name || "Tasks"} page and set a reminder to ${remCall.fc.args?.reminder_text || "do it"}.`,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
        };
      }
      if (remCall && executed.length === 1) {
        return {
          reply: `Done, sir. I've set a reminder to ${remCall.fc.args?.reminder_text || "complete your task"}.`,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
        };
      }
      const listCall = executed.find((x) => x.fc.name === "list_alexa_reminders" && x.result.ok);
      if (listCall && executed.length === 1) {
        if (listCall.result.count === 0) {
          return {
            reply: "You have no active reminders right now, sir.",
            needsReminderPermission: false,
            pendingEmail: state.pendingEmail,
          };
        }
        const items = listCall.result.reminders.map((r) => r.text).join(", ");
        return {
          reply: `You have ${listCall.result.count} active ${listCall.result.count === 1 ? "reminder" : "reminders"}, sir: ${items}.`,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
        };
      }
      const syncCall = executed.find((x) => x.fc.name === "sync_google_context" && x.result.ok);
      if (syncCall && executed.length === 1) {
        return {
          reply: "Synced, sir. I now have the latest updates from your Google Drive pages and calendar.",
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
        };
      }
      const sendCall = executed.find((x) => x.fc.name === "confirm_send_pending_email");
      if (sendCall && executed.length === 1) {
        if (sendCall.result.ok) {
          return {
            reply: `Email sent to ${sendCall.result.to}, sir.`,
            needsReminderPermission: false,
            pendingEmail: null,
          };
        }
        return {
          reply: `I couldn't send that email, sir: ${sendCall.result.error || "unknown error"}.`,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
        };
      }
      const draftCall = executed.find((x) => x.fc.name === "prepare_email_draft");
      if (draftCall && executed.length === 1) {
        if (draftCall.result.ok) {
          const d = draftCall.result.draft;
          return {
            reply: `I have prepared an email to ${d.to}, subject ${d.subject}, saying ${d.body}. Should I send it, sir?`,
            needsReminderPermission: false,
            pendingEmail: state.pendingEmail,
            skipAutoExtract: true,
          };
        }
        return {
          reply: draftCall.result.error,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
          skipAutoExtract: true,
        };
      }
      const rememberCall = executed.find((x) => x.fc.name === "remember_fact" && x.result.ok);
      if (rememberCall && executed.length === 1) {
        return {
          reply: `Noted, sir. I will remember that.`,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
          skipAutoExtract: true,
        };
      }
      const forgetCall = executed.find((x) => x.fc.name === "forget_memory" && x.result.ok);
      if (forgetCall && executed.length === 1) {
        return {
          reply: `Done, sir. I have removed ${forgetCall.result.topic} from my memory.`,
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
          skipAutoExtract: true,
        };
      }
      const waCall = executed.find((x) => x.fc.name === "send_whatsapp_to_self");
      if (waCall && executed.length === 1) {
        if (waCall.result.ok) {
          return {
            reply: "Sent to your WhatsApp, sir.",
            needsReminderPermission: false,
            pendingEmail: state.pendingEmail,
            skipAutoExtract: true,
          };
        }
        return {
          reply: waCall.result.error || "I couldn't send that WhatsApp message, sir.",
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
          skipAutoExtract: true,
        };
      }
      const completeCall = executed.find((x) => x.fc.name === "complete_task");
      if (completeCall && executed.length === 1) {
        if (completeCall.result.ok) {
          return {
            reply: `Done, sir. I've checked off ${completeCall.result.completed} on your Tasks page.`,
            needsReminderPermission: false,
            pendingEmail: state.pendingEmail,
            skipAutoExtract: true,
          };
        }
        return {
          reply: completeCall.result.error || "I couldn't find that open task, sir.",
          needsReminderPermission: false,
          pendingEmail: state.pendingEmail,
          skipAutoExtract: true,
        };
      }

      const responseParts = executed.map(({ fc, result }) => ({
        functionResponse: {
          name: fc.name,
          ...(fc.id ? { id: fc.id } : {}),
          response: result,
        },
      }));
      workingContents.push({ role: "user", parts: responseParts });
    }

    return {
      reply: "I completed the actions, sir, though I ran out of time to summarize.",
      needsReminderPermission,
      pendingEmail: state.pendingEmail,
    };
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "GET") {
      return new Response("Jarvis backend (v3.0-dev) is online.", { status: 200 });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    try {
      const body = await request.json();

      if (env.ALEXA_SKILL_ID) {
        const appId =
          body.session?.application?.applicationId || body.context?.System?.application?.applicationId;
        if (appId !== env.ALEXA_SKILL_ID) {
          return new Response("Forbidden", { status: 403 });
        }
      }

      const req = body.request || {};
      const sessionAttributes = body.session?.attributes || {};
      const history = Array.isArray(sessionAttributes.history) ? sessionAttributes.history : [];

      if (req.type === "LaunchRequest") {
        // Warm KV snapshot + memory cache in the background while Alexa speaks the greeting
        ctx.waitUntil(
          (async () => {
            const snap = await getCachedSnapshot(env, ctx);
            await getMemoryState(env, snap);
          })()
        );
        return alexaResponse("At your service, sir. How may I assist you?", {
          keepOpen: true,
          sessionAttributes: { history: [] },
        });
      }

      if (req.type === "SessionEndedRequest") {
        ctx.waitUntil(flushMemoryOnSessionEnd(env));
        return new Response(JSON.stringify({ version: "1.0", response: {} }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (req.type === "IntentRequest") {
        const intentName = req.intent?.name;

        if (intentName === "AMAZON.StopIntent" || intentName === "AMAZON.CancelIntent") {
          ctx.waitUntil(flushMemoryOnSessionEnd(env));
          return alexaResponse("Very good, sir. Standing by.", { keepOpen: false });
        }

        if (intentName === "AMAZON.HelpIntent") {
          return alexaResponse(
            "Ask me about your schedule, tasks, or Drive pages, tell me to remember something, or set a reminder, sir.",
            { keepOpen: true, sessionAttributes }
          );
        }

        if (intentName === "AMAZON.FallbackIntent") {
          return alexaResponse(
            "Apologies, sir. Try starting with remember, remind me, send, check, add, tell me, what is, or jarvis.",
            { keepOpen: true, sessionAttributes }
          );
        }

        if (intentName === "AMAZON.YesIntent" && sessionAttributes.pendingEmail) {
          const sendRes = await callGas(
            env,
            { action: "send_email", ...sessionAttributes.pendingEmail },
            5000
          );
          const nextAttrs = {
            ...sessionAttributes,
            pendingEmail: sendRes.ok ? null : sessionAttributes.pendingEmail,
          };
          const reply = sendRes.ok
            ? `Email sent to ${sendRes.to}, sir.`
            : `I couldn't send that email, sir: ${sendRes.error || "unknown error"}.`;
          return alexaResponse(reply, { keepOpen: true, sessionAttributes: nextAttrs });
        }

        if (intentName === "AMAZON.NoIntent" && sessionAttributes.pendingEmail) {
          return alexaResponse("Very well, sir. I've discarded that email draft.", {
            keepOpen: true,
            sessionAttributes: { ...sessionAttributes, pendingEmail: null },
          });
        }

        let userQuery = req.intent?.slots?.query?.value?.trim();
        if (!userQuery && intentName === "AMAZON.YesIntent") userQuery = "yes";
        if (!userQuery && intentName === "AMAZON.NoIntent") userQuery = "no";

        if (!userQuery) {
          return alexaResponse("I didn't quite catch that, sir. Could you repeat it?", {
            keepOpen: true,
            sessionAttributes,
          });
        }

        if (/^(stop|cancel|exit|goodbye|bye|nothing|never ?mind)$/i.test(userQuery)) {
          ctx.waitUntil(flushMemoryOnSessionEnd(env));
          return alexaResponse("Very good, sir. Standing by.", { keepOpen: false });
        }

        if (!env.GEMINI_API_KEY) {
          return alexaResponse("My Gemini API key is missing in Cloudflare settings, sir.", {
            keepOpen: false,
          });
        }

        const alexaCtx = {
          apiEndpoint: body.context?.System?.apiEndpoint,
          apiAccessToken: body.context?.System?.apiAccessToken,
          locale: req.locale || "en-IN",
        };

        const wantsBriefing = /\b(brief(ing)?|brief me|my day|status report)\b/i.test(userQuery);
        const [snapshot, activeReminders] = await Promise.all([
          getCachedSnapshot(env, ctx),
          wantsBriefing ? listAlexaReminders(alexaCtx).catch(() => null) : Promise.resolve(null),
        ]);
        const memory = await getMemoryState(env, snapshot);
        const updatedHistory = [
          ...history.slice(-(MAX_SESSION_TURNS - 2)),
          { role: "user", parts: [{ text: userQuery }] },
        ];

        let result;
        try {
          result = await askGeminiWithTools(
            env.GEMINI_API_KEY,
            updatedHistory,
            alexaCtx,
            env,
            ctx,
            snapshot,
            memory,
            sessionAttributes.pendingEmail || null,
            activeReminders,
            !wantsBriefing
          );
        } catch (err) {
          let msg;
          if (err?.message === "OVERLOADED") {
            msg = "Apologies, sir. Google's AI service is temporarily busy—please try again in a few seconds.";
          } else if (err?.name === "AbortError") {
            msg = "Apologies, sir. My connection timed out.";
          } else {
            msg = "Apologies, sir. I ran into a temporary issue reaching Gemini.";
          }
          return alexaResponse(msg, { keepOpen: true, sessionAttributes });
        }

        if (result.needsReminderPermission) {
          return alexaResponse(result.reply, {
            keepOpen: false,
            permissionScopes: ["alexa::alerts:reminders:skill:readwrite"],
          });
        }

        updatedHistory.push({ role: "model", parts: [{ text: result.reply }] });

        if (!result.skipAutoExtract) {
          ctx.waitUntil(processMemoryInBackground(env, userQuery, result.reply));
        }

        return alexaResponse(result.reply, {
          keepOpen: true,
          sessionAttributes: {
            history: updatedHistory.slice(-MAX_SESSION_TURNS),
            pendingEmail: result.pendingEmail || null,
          },
        });
      }

      return alexaResponse("Standing by, sir.", { keepOpen: false });
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
  },
};
