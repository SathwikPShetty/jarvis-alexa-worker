const GEMINI_MODEL = "gemini-flash-lite-latest";

const JARVIS_SYSTEM_PROMPT =
  "You are JARVIS, Tony Stark's AI assistant. " +
  "Be concise (1 to 3 short sentences), helpful, and slightly witty, addressing the user as Sir. " +
  "Output ONLY plain spoken text—never use markdown, asterisks, bullet points, or emojis.";

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function alexaResponse(text, { keepOpen = true, sessionAttributes = {} } = {}) {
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

  return new Response(
    JSON.stringify({
      version: "1.0",
      sessionAttributes,
      response,
    }),
    { headers: { "Content-Type": "application/json" } }
  );
}

async function askGemini(apiKey, history) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: JARVIS_SYSTEM_PROMPT }] },
          contents: history,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 200,
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 120)}`);
    }

    const data = await res.json();
    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return reply || "I'm afraid I drew a blank on that one, sir.";
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Jarvis backend is online.", { status: 200 });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    try {
      const body = await request.json();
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
          return alexaResponse("Just ask me anything, sir—for example, say tell me or explain followed by your question.", {
            keepOpen: true,
            sessionAttributes,
          });
        }

        if (intentName === "AMAZON.FallbackIntent") {
          return alexaResponse("Apologies, sir. Try starting with tell me, explain, what is, or jarvis.", {
            keepOpen: true,
            sessionAttributes,
          });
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

        const updatedHistory = [
          ...history.slice(-8),
          { role: "user", parts: [{ text: userQuery }] },
        ];

        let reply;
        try {
          reply = await askGemini(env.GEMINI_API_KEY, updatedHistory);
        } catch (err) {
          const msg = err?.name === "AbortError"
            ? "Apologies, sir. My connection to Gemini timed out."
            : `Apologies, sir. Gemini returned an error: ${err?.message || "unknown error"}.`;
          return alexaResponse(msg, {
            keepOpen: true,
            sessionAttributes,
          });
        }

        updatedHistory.push({ role: "model", parts: [{ text: reply }] });

        return alexaResponse(reply, {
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
