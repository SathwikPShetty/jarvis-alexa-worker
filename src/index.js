const GEMINI_MODEL = "gemini-flash-lite-latest";
const DEFAULT_TIMEZONE = "Asia/Kolkata";

const BASE_SYSTEM_PROMPT =
  "You are JARVIS, Tony Stark's AI assistant. " +
  "Be concise (1 to 3 short sentences), helpful, and slightly witty, addressing the user as Sir. " +
  "Output ONLY plain spoken text—never use markdown, asterisks, bullet points, or emojis. " +
  "When the user asks to set a reminder or be reminded about a task, call set_alexa_reminder. " +
  "When the user asks what reminders they have, call list_alexa_reminders.";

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
              description: "Seconds from now to trigger the reminder (for relative times like 'in 10 minutes').",
            },
            scheduled_time: {
              type: "STRING",
              description: "Local date-time in YYYY-MM-DDTHH:mm:ss format (Asia/Kolkata), e.g. 2026-12-15T19:00:00.",
            },
          },
          required: ["reminder_text"],
        },
      },
      {
        name: "list_alexa_reminders",
        description: "Fetch the user's upcoming Alexa reminders.",
        parameters: {
          type: "OBJECT",
          properties: {},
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

async function executeToolCall(call, alexaCtx) {
  const args = call.args || {};
  if (call.name === "set_alexa_reminder") {
    return createAlexaReminder(alexaCtx, args);
  }
  if (call.name === "list_alexa_reminders") {
    return listAlexaReminders(alexaCtx);
  }
  return { ok: false, error: `Unknown tool: ${call.name}` };
}

async function callGemini(apiKey, contents, signal) {
  const systemPrompt = `${BASE_SYSTEM_PROMPT}\nCurrent local date and time: ${getLocalNowString()}.`;
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        tools: GEMINI_TOOLS,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 250,
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 120)}`);
  }

  return res.json();
}

async function askGeminiWithTools(apiKey, history, alexaCtx) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  const workingContents = [...history];
  let needsReminderPermission = false;

  try {
    for (let step = 0; step < 3; step++) {
      const data = await callGemini(apiKey, workingContents, controller.signal);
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
        };
      }

      workingContents.push(modelContent);

      const responseParts = [];
      for (const part of calls) {
        const fc = part.functionCall;
        const result = await executeToolCall(fc, alexaCtx);
        if (result.needsPermission) {
          needsReminderPermission = true;
        }

        // Fast-path replies for reminder tools to stay well under Alexa's 8-second timeout
        if (fc.name === "set_alexa_reminder" && result.ok) {
          return {
            reply: `Done, sir. I've set a reminder to ${fc.args?.reminder_text || "complete your task"}.`,
            needsReminderPermission: false,
          };
        }
        if (fc.name === "list_alexa_reminders" && result.ok) {
          if (result.count === 0) {
            return {
              reply: "You have no active reminders right now, sir.",
              needsReminderPermission: false,
            };
          }
          const items = result.reminders.map((r) => r.text).join(", ");
          return {
            reply: `You have ${result.count} active ${result.count === 1 ? "reminder" : "reminders"}, sir: ${items}.`,
            needsReminderPermission: false,
          };
        }

        responseParts.push({
          functionResponse: {
            name: fc.name,
            ...(fc.id ? { id: fc.id } : {}),
            response: result,
          },
        });
      }

      workingContents.push({ role: "user", parts: responseParts });

      if (needsReminderPermission) {
        return {
          reply:
            "Sir, I need Reminders permission first. I have sent a permission card to your Alexa app—please enable Reminders there and try again.",
          needsReminderPermission: true,
        };
      }
    }

    return {
      reply: "I completed the actions, sir, though I ran out of time to summarize.",
      needsReminderPermission,
    };
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Jarvis backend (v2.0-dev) is online.", { status: 200 });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    try {
      const body = await request.json();

      if (env.ALEXA_SKILL_ID) {
        const appId = body.session?.application?.applicationId || body.context?.System?.application?.applicationId;
        if (appId !== env.ALEXA_SKILL_ID) {
          return new Response("Forbidden", { status: 403 });
        }
      }

      const req = body.request || {};
      const sessionAttributes = body.session?.attributes || {};
      const history = Array.isArray(sessionAttributes.history) ? sessionAttributes.history : [];

      if (req.type === "LaunchRequest") {
        return alexaResponse("At your service, sir. How may I assist you?", {
          keepOpen: true,
          sessionAttributes: { history: [] },
        });
      }

      if (req.type === "SessionEndedRequest") {
        return new Response(JSON.stringify({ version: "1.0", response: {} }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (req.type === "IntentRequest") {
        const intentName = req.intent?.name;

        if (intentName === "AMAZON.StopIntent" || intentName === "AMAZON.CancelIntent") {
          return alexaResponse("Very good, sir. Standing by.", { keepOpen: false });
        }

        if (intentName === "AMAZON.HelpIntent") {
          return alexaResponse(
            "Ask me anything or tell me to set a reminder, sir—for example, say remind me to study at 7 PM.",
            { keepOpen: true, sessionAttributes }
          );
        }

        if (intentName === "AMAZON.FallbackIntent") {
          return alexaResponse(
            "Apologies, sir. Try starting with remind me, tell me, explain, what is, or jarvis.",
            { keepOpen: true, sessionAttributes }
          );
        }

        const userQuery = req.intent?.slots?.query?.value?.trim();
        if (!userQuery) {
          return alexaResponse("I didn't quite catch that, sir. Could you repeat it?", {
            keepOpen: true,
            sessionAttributes,
          });
        }

        if (/^(stop|cancel|exit|goodbye|bye|nothing|never ?mind)$/i.test(userQuery)) {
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

        const updatedHistory = [
          ...history.slice(-8),
          { role: "user", parts: [{ text: userQuery }] },
        ];

        let result;
        try {
          result = await askGeminiWithTools(env.GEMINI_API_KEY, updatedHistory, alexaCtx);
        } catch (err) {
          const msg =
            err?.name === "AbortError"
              ? "Apologies, sir. My connection to Gemini timed out."
              : `Apologies, sir. Gemini returned an error: ${err?.message || "unknown error"}.`;
          return alexaResponse(msg, { keepOpen: true, sessionAttributes });
        }

        if (result.needsReminderPermission) {
          return alexaResponse(result.reply, {
            keepOpen: false,
            permissionScopes: ["alexa::alerts:reminders:skill:readwrite"],
          });
        }

        updatedHistory.push({ role: "model", parts: [{ text: result.reply }] });

        return alexaResponse(result.reply, {
          keepOpen: true,
          sessionAttributes: { history: updatedHistory.slice(-10) },
        });
      }

      return alexaResponse("Standing by, sir.", { keepOpen: false });
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
  },
};
