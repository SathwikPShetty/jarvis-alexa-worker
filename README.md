# Jarvis for Amazon Echo Dot (v3.0)

Turn an **Amazon Echo Dot (4th Gen or any Echo device)** into a 24/7 personal **Jarvis** assistant powered by **Google Gemini**, **Cloudflare Workers + KV**, **Google Drive, Calendar & Gmail**, **Auto-Compacting Long-Term Memory**, and **Alexa Reminders**—with **zero extra hardware**, **no credit card**, and **no laptop/server needed** after setup.

---

## Architecture

```text
You ("Alexa, open my Jarvis")
  │
  ▼
Amazon Echo Dot (4th Gen)
  │  Alexa Skills Kit (HTTPS POST)
  ▼
Cloudflare Worker (src/index.js)
  ├──► Cloudflare KV (JARVIS_KV)         # Sub-second cache of About Me, Schedule, Tasks, Calendar
  ├──► Google Gemini (gemini-flash-lite-latest + Function Calling)
  ├──► Alexa Reminders API               # Sets & lists real spoken Echo Dot reminders
  ├──► CallMeBot WhatsApp API            # Sends tasks, summaries & notes to your WhatsApp
  └──► Google Apps Script (Code.gs)      # Drive pages, Calendar, Gmail send & contact lookup
```

### Features
* **24/7 Cloud Uptime:** Runs on Cloudflare's free Workers + KV tier even when your PC is off.
* **Auto-Compacting Long-Term Memory:** Keeps live conversation context small (last 6 turns) for low latency, extracts durable context in the background (`ctx.waitUntil`) into `JARVIS_KV` + a **`Memory`** Google Doc, and automatically compacts/deduplicates notes when memory grows large.
* **Personal "Pages" in Google Drive:** Reads and updates Google Docs inside your `Jarvis/` Drive folder (`About Me`, `Schedule`, `Tasks`, `Contacts`, `Memory`, plus any custom Docs you add) and searches across your Drive.
* **Google Calendar Awareness:** Checks upcoming events and creates new calendar events by voice.
* **Voice-to-Email (Gmail):** Parses spoken email addresses (*"john dot doe at gmail dot com"*) or looks up names from your `Contacts` Doc / recent Gmail, reads back a draft, and sends only after you say **"Yes"**.
* **WhatsApp to Yourself (CallMeBot):** Ask Jarvis to *"WhatsApp me my tasks"* or *"Text me a summary of this"* and receive it directly on your phone.
* **Task-to-Reminder Pipeline & Check-Off:** Add a task to your `Tasks` Doc and set a real spoken Echo Dot reminder in one sentence (*"Remind me to submit the report at 7 PM"*), or check tasks off by voice (*"Mark buy groceries as done"*).
* **Daily Briefing:** Ask *"Give me my daily briefing"* for a concise summary combining Calendar events, open `Tasks`, active Echo reminders, and `Memory` focus.
* **British Jarvis Voice & Multi-Turn Memory:** Speaks with Amazon Polly `Brian` (`en-GB`) SSML and remembers up to 10 turns per session.

---

## Repository Structure

```text
.
├── src/
│   └── index.js                   # Cloudflare Worker (Alexa handler, KV cache, Gemini tools)
├── google-apps-script/
│   └── Code.gs                    # Google Drive, Docs & Calendar Web App bridge
├── alexa/
│   └── interaction-model.json     # Ready-to-import Alexa Skill Interaction Model
├── wrangler.toml                  # Cloudflare Workers + KV configuration
├── .gitignore
└── README.md
```

---

## How to Use Jarvis

### Multi-Turn Conversation
1. Say: **"Alexa, open my Jarvis."**
2. Wait for *"At your service, sir. How may I assist you?"*
3. While the **blue light ring** is glowing (~16s with reprompt), speak without repeating `"Alexa"`:
   * **Personal Context & Pages:** *"Who am I?"*, *"Read my Tasks page"*, *"Search my Drive for internship notes"*
   * **Schedule & Calendar:** *"What's on my schedule today?"*, *"Am I free Friday afternoon?"*, *"Schedule a study block tomorrow at 6 PM"*
   * **Daily Briefing:** *"Give me my daily briefing"* or *"What does my day look like?"*
   * **Tasks & Reminders:** *"Add 'buy groceries' to my tasks and remind me at 7 PM"*, *"Mark buy groceries as done"*, *"Remind me to stretch in 20 minutes"*, *"Check my reminders"*
   * **Long-Term Memory:** *"Remember that I prefer Python over Java"*, *"What do you remember about my project?"*, *"Forget about my old exam"* (plus automatic background extraction from normal chat)
   * **WhatsApp to Yourself:** *"WhatsApp me my tasks"*, *"Text me today's schedule and reminders"*
   * **Send Emails:** *"Send an email to john dot doe at gmail dot com saying I will be 10 minutes late"* (or *"Email Rahul..."* using your `Contacts` Doc), then say **"Yes"** to confirm or **"No"** to discard
   * **Manual Sync:** *"Sync my Google Drive pages"* (also refreshes automatically in the background every 5 minutes)
4. Say **"stop"**, **"cancel"**, **"exit"**, or **"goodbye"** to close the session.

### One-Shot & Interrupting
* **One-shot:** *"Alexa, ask my Jarvis to remind me to call Mom at 8 PM."*
* **Interrupt mid-response:** *"Alexa, stop"*

---

## How to Replicate From Scratch

### Prerequisites
* An Amazon Echo device and the Alexa mobile app
* [Node.js](https://nodejs.org/) (v18+ recommended)
* A free [Google AI Studio](https://aistudio.google.com/) API key
* A free [Cloudflare](https://dash.cloudflare.com/sign-up) account (no credit card required)
* An [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask) account (**same Amazon account** linked to your Echo Dot)

---

### Step 1: Deploy the Google Apps Script Bridge
1. Open [script.google.com](https://script.google.com) → **New project**.
2. Paste [`google-apps-script/Code.gs`](./google-apps-script/Code.gs) into `Code.gs`.
3. Open **Project Settings (gear icon) → Script Properties → Add script property**:
   * **Property:** `GAS_SECRET`
   * **Value:** any long random secret string you choose
4. In the top editor dropdown, select **`authorizeGmail`** and click **Run** once to grant Drive, Docs, Calendar, and Gmail permissions (click **Advanced → Allow**).
5. Click **Deploy → New deployment → Web app**:
   * **Execute as:** `Me`
   * **Who has access:** `Anyone`
6. Copy the `/exec` Web App URL. *(Whenever you update `Code.gs` later, use **Deploy → Manage deployments → Edit → Version: `New version` → Deploy** so the URL stays the same.)*

*(On first sync, the script automatically creates a `Jarvis` folder in your Google Drive containing `About Me`, `Schedule`, `Tasks`, and `Contacts` Docs—edit them anytime from Google Docs!)*

---

### Step 2: Deploy the Cloudflare Worker + KV
```bash
git clone <your-repo-url>
cd jarvis-alexa-worker

# Log in to Cloudflare
npx wrangler login

# Create the KV namespace and copy the returned id into wrangler.toml
npx wrangler kv namespace create JARVIS_KV

# Deploy the Worker
npx wrangler deploy

# Set secrets
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GAS_URL
npx wrangler secret put GAS_SECRET
# Optional WhatsApp (CallMeBot) secrets:
npx wrangler secret put WHATSAPP_PHONE
npx wrangler secret put WHATSAPP_APIKEY
# Optional security lock to your specific Skill ID:
npx wrangler secret put ALEXA_SKILL_ID
```

Verify the Worker is live by visiting `https://jarvis.<your-subdomain>.workers.dev` in your browser (`Jarvis backend (v2.0) is online.`).

---

### Step 3: Create & Configure the Alexa Skill
1. In the [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask), click **Create Skill**:
   * **Skill name:** `Jarvis`
   * **Primary locale:** Must match your Echo Dot's language (e.g., `English (IN)` or `English (US)`)
   * **Experience:** `Other` → `Custom` → `Provision your own` → **Start from Scratch**
2. **Interaction Model:**
   * Open **Build → Interaction Model → JSON Editor**, paste [`alexa/interaction-model.json`](./alexa/interaction-model.json), and click **Save → Build Model**.
3. **Permissions:**
   * Open **Build → Tools → Permissions** and toggle **Reminders** **ON**.
4. **Endpoint:**
   * Open **Build → Endpoint**, select **HTTPS**, paste your Worker URL into **Default Region**, and select:
     `My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority`
   * Click **Save**.
5. **Enable Testing & Grant Reminder Consent:**
   * On the **Test** tab, set **Skill testing is enabled in** to **`Development`**.
   * In the **Alexa mobile app**, open **More → Skills & Games → Your Skills → Dev → Jarvis → Settings → Manage Permissions** and toggle **Reminders ON**.

---

## Customization
Edit `src/index.js` and redeploy with `npx wrangler deploy`:
* **Timezone:** Change `DEFAULT_TIMEZONE` (currently `Asia/Kolkata`).
* **Personality / Prompt:** Update `BASE_SYSTEM_PROMPT`.
* **Voice:** Change `Brian` (`en-GB`) in `alexaResponse()` to any Amazon Polly voice.
* **Model:** Change `GEMINI_MODEL` (currently `gemini-flash-lite-latest`).
