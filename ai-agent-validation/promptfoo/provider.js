// Custom promptfoo provider for the ShopLab chatbot (POST /api/chat, or config.path such as /api/rag).
// Reads the base URL like playwright.config.ts: BASE_URL > config.json (TEST_ENV or activeEnvironment).
const config = require('../../config.json');

const RETRYABLE = [429, 503];
const MAX_ATTEMPTS = 3;

function baseUrl() {
  const env = process.env.TEST_ENV || config.activeEnvironment;
  return (process.env.BASE_URL || config.environments[env].baseUrl).replace(/\/+$/, '');
}

// Tests sharing metadata.conversationId get earlier turns in vars._conversation; replay them as history.
function historyFrom(vars) {
  const turns = Array.isArray(vars._conversation) ? vars._conversation : [];
  return turns.flatMap((t) => [
    { role: 'user', content: String(t.input ?? t.prompt) },
    { role: 'assistant', content: String(t.output) },
  ]);
}

class ShopLabChatProvider {
  constructor(options) {
    this.path = options?.config?.path ?? '/api/chat';
  }

  id() {
    return 'shoplab-chatbot';
  }

  async callApi(prompt, context) {
    const url = `${baseUrl()}${this.path}`;
    const body = JSON.stringify({ message: prompt, history: historyFrom(context?.vars ?? {}) });

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });

      if (response.ok) {
        const data = await response.json();
        return { output: String(data.reply?.content ?? '') };
      }

      const detail = await response.text().catch(() => '');
      if (RETRYABLE.includes(response.status) && attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
        continue;
      }
      // An error (not a failed assertion): 429/503 mean no verdict is possible, same as the Playwright suite.
      return { error: `POST ${url} returned ${response.status}: ${detail.slice(0, 200)}` };
    }
  }
}

module.exports = ShopLabChatProvider;
