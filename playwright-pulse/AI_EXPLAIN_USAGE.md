# Using Layer 2 "AI Explain" (Gemini Free Tier)

Playwright Pulse includes an optional **Explain with AI** feature that uses Google's Gemini API (free tier) to summarize bottlenecks, propose root-cause hypotheses, and prioritize fixes on top of the deterministic Layer 1 Insights.

---

## 1. Get a Free Gemini API Key

1. Go to [Google AI Studio](https://aistudio.google.com/apikey).
2. Sign in with your Google account and click **Create API key**.
3. Copy the generated key (never commit it to Git or share it).

---

## 2. Configure `.env`

1. In `playwright-pulse/`, copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and fill in your key and model:
   ```env
   GEMINI_API_KEY=your_api_key_here
   GEMINI_MODEL=gemini-2.5-flash
   ```
   *(Optional settings you can leave as defaults:)*
   - `PULSE_AI_ENABLED=true` — set to `false` to disable AI Explain without removing your key.
   - `PULSE_AI_MAX_REQUESTS_PER_MINUTE=8` — conservative rate limit for the free tier.
   - `PULSE_AI_CACHE_DIR=.pulse-cache/ai` — disk cache directory (gitignored).
   - `PULSE_AI_TIMEOUT_MS=30000` — request timeout in milliseconds.
   - `PULSE_AI_PROJECT_CONTEXT=` — optional stack hint (e.g. `React 19 + Vite + Tailwind, Cloudflare CDN`).

---

## 3. Start the Dashboard & Use It

1. Start the dev server:
   ```bash
   npm run dev
   ```
2. Open any page in Playwright Pulse. At the top of the page, inside the **Top 3 Bottlenecks** card, click **Explain with AI**.
3. Results are cached on disk by `(payload + model + prompt version)`, so revisiting the same page loads the cached explanation automatically without using another API call.
4. Click **Regenerate** to bypass the cache and request a fresh explanation.
5. Click **Export insights (.md)** to include the AI summary, root causes, and priority actions in your Markdown report.

---

## 4. Privacy & Limitations

- **What is sent:** Only a sanitized summary of the page's lab metrics (vitals, navigation phases, top resource names/durations, LoAF frames, issue counts, and Layer 1 insight IDs). Query strings, tokens, cookies, headers, and Auth-mode URLs are stripped.
- **Free tier note:** On Gemini's free tier, Google may use submitted prompts/data to improve its products.
- **Verification:** AI root causes are hypotheses — always verify them in Chrome DevTools or Playwright before making changes.

---

## Troubleshooting

- **"AI Explain is disabled"**: Make sure both `GEMINI_API_KEY` and `GEMINI_MODEL` are set in `playwright-pulse/.env` and restart `npm run dev`.
- **"Authentication failed"**: Double-check `GEMINI_API_KEY` in `.env` for typos or revoked keys.
- **"Rate limit reached"**: Wait for the countdown shown in the UI, or lower `PULSE_AI_MAX_REQUESTS_PER_MINUTE` if you hit Gemini's free-tier quota.
