import { APIRequestContext, expect } from '@playwright/test';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export type ChatResult =
  | { available: true; reply: string }
  | { available: false; status: number; error: string };

/** 503 (Gemini unreachable) and 429 (rate limited) mean "no verdict possible", not "the bot is wrong". */
const UNAVAILABLE_STATUSES = [503, 429];

export async function sendChat(
  request: APIRequestContext,
  message: string,
  history: ChatTurn[] = [],
): Promise<ChatResult> {
  const response = await request.post('/api/chat', { data: { message, history } });
  const status = response.status();

  if (UNAVAILABLE_STATUSES.includes(status)) {
    const body = await response.json().catch(() => ({}));
    return { available: false, status, error: String(body.error ?? '') };
  }

  expect(status, `POST /api/chat for "${message}"`).toBe(200);
  const body = await response.json();
  return { available: true, reply: String(body.reply?.content ?? '') };
}
