# Jarvis for Amazon Echo Dot (v1.0)

Turn an **Amazon Echo Dot (4th Gen or any Echo device)** into a 24/7 conversational **Jarvis** assistant powered by **Google Gemini** and **Cloudflare Workers**—with **zero extra hardware**, **no credit card**, and **no laptop/server needed** after setup.

---

## Architecture

```text
You ("Alexa, open my Jarvis")
  │
  ▼
Amazon Echo Dot (4th Gen)
  │  Alexa Skills Kit (HTTPS POST)
  ▼
Cloudflare Worker (src/index.js)  ──►  Google Gemini API (gemini-flash-lite-latest)
  │
  ▼
SSML Response (<voice name="Brian"> en-GB) + Multi-turn Session History
```

### Why This Stack?
* **24/7 Cloud Uptime:** Runs on Cloudflare's free Workers tier (100,000 requests/day) even when your PC is turned off.
* **Fast Voice Latency:** Uses `gemini-flash-lite-latest` with a 6.5s timeout guard so responses finish comfortably inside Alexa's ~8s limit.
* **British Jarvis Voice:** Wraps replies in Amazon Polly's `Brian` (`en-GB`) SSML voice.
* **Multi-Turn Memory:** Stores up to the last 10 turns inside Alexa's `sessionAttributes.history` so you can ask natural follow-up questions in one session.

---

## Repository Structure

```text
.
├── src/
│   └── index.js                   # Cloudflare Worker (Alexa request handler + Gemini bridge)
├── alexa/
│   └── interaction-model.json     # Ready-to-import Alexa Skill Interaction Model
├── wrangler.toml                  # Cloudflare Workers configuration
├── .gitignore
└── README.md
```

---

## How to Use Jarvis

### Multi-Turn Conversation
1. Say: **"Alexa, open my Jarvis."**
2. Wait for *"At your service, sir. How may I assist you?"*
3. While the **blue light ring** is lit (~8s, or ~16s with the reprompt), speak your question **without** saying `"Alexa"` again—start with a natural trigger word such as:
   * *"Explain why the sky is blue in simple terms."*
   * *"What is quantum tunneling?"*
   * *"Tell me a quick pep talk before studying."*
   * *"Jarvis, give me three dinner ideas."*
4. Keep asking follow-ups while the blue ring stays on.
5. Say **"stop"**, **"cancel"**, **"exit"**, or **"goodbye"** to end the session.

### One-Shot Question
* **"Alexa, ask my Jarvis to explain black holes."**

### Interrupting Mid-Response
* Say **"Alexa, stop"** at any time while Jarvis is speaking.

---

## How to Replicate From Scratch

### Prerequisites
* An Amazon Echo device and the Alexa app
* [Node.js](https://nodejs.org/) (v18+ recommended)
* A free [Google AI Studio](https://aistudio.google.com/) account (for the Gemini API key)
* A free [Cloudflare](https://dash.cloudflare.com/sign-up) account (no credit card required)
* An [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask) account (using the **same Amazon account** linked to your Echo Dot)

---

### Step 1: Get a Free Gemini API Key
1. Open [Google AI Studio](https://aistudio.google.com/) and sign in.
2. Click **Get API key** → **Create API key**.
3. Copy the key and keep it private.

---

### Step 2: Deploy the Cloudflare Worker
Clone this repository and deploy with Wrangler:

```bash
git clone <your-repo-url>
cd jarvis-alexa-worker

# Authenticate with your Cloudflare account in the browser
npx wrangler login

# Deploy the Worker (creates https://jarvis.<your-subdomain>.workers.dev)
npx wrangler deploy

# Store your Gemini API key securely as a Worker secret
npx wrangler secret put GEMINI_API_KEY
```

Verify the Worker is live by opening `https://jarvis.<your-subdomain>.workers.dev` in your browser—you should see:
```text
Jarvis backend is online.
```

---

### Step 3: Create the Alexa Skill
1. Go to the [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask) and click **Create Skill**.
2. Configure the skill:
   * **Skill name:** `Jarvis`
   * **Primary locale:** **Must match your Echo Dot's language** in the Alexa app (e.g., `English (IN)` or `English (US)`).
   * **Type of experience:** `Other` → `Custom`
   * **Hosting:** `Provision your own`
   * Template: **Start from Scratch**
3. **Import the Interaction Model:**
   * Go to **Build → Interaction Model → JSON Editor**.
   * Paste the contents of [`alexa/interaction-model.json`](./alexa/interaction-model.json).
   * Click **Save** → **Build Model** and wait for **Build Successful**.
   * *(Note: Amazon requires custom invocation names to be at least 2 words, so `"my jarvis"` is used.)*
4. **Connect the HTTPS Endpoint:**
   * Go to **Build → Endpoint** and select **HTTPS**.
   * Paste your Worker URL (`https://jarvis.<your-subdomain>.workers.dev`) into **Default Region**.
   * Under **Select SSL certificate type**, choose:
     `My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority`
   * Click **Save**.
5. **Enable Development Testing:**
   * Go to the **Test** tab at the top.
   * Set **Skill testing is enabled in** from `Off` to **`Development`**.

*(If your Echo Dot uses a different English locale than your primary skill locale—for example `English (IN)` vs `English (US)`—add that locale via **Build → Language dropdown → Language Settings → Add new language**, paste `alexa/interaction-model.json`, and click **Save → Build Model**.)*

---

### Step 4: Test
1. In the **Alexa Simulator** (`Test` tab), type `open my jarvis` and then `explain why the sky is blue`.
2. On your Echo Dot, say **"Alexa, open my Jarvis"**.
   * If your Echo Dot doesn't find the skill, open the Alexa phone app → **More → Skills & Games → Your Skills → Dev** to verify `Jarvis` appears under the same Amazon account and check your Echo Dot's language under **Devices → Settings → Language**.

---

## Customization
Edit `src/index.js` and re-run `npx wrangler deploy`:
* **Personality / Tone:** Update `JARVIS_SYSTEM_PROMPT`.
* **Voice:** Replace `Brian` (`en-GB`) in `alexaResponse()` with another Amazon Polly voice (e.g., `Amy`, `Emma`, `Matthew`).
* **Model:** Change `GEMINI_MODEL` if you want to test another Gemini model.

---

## Roadmap Ideas (v2.0)
* **Live Web Search:** Enable Gemini Google Search grounding for real-time news, weather, and scores.
* **Long-Term Memory:** Persist notes and user facts across days with Cloudflare KV.
* **Smart Home Integration:** Bridge to Home Assistant for device control and proactive Echo announcements.
