/** Minimal Gemini REST helpers (embeddings, text generation, function calling) for RAG and the agent. */

export const GEMINI_BASE_URL =
  process.env.GEMINI_BASE_URL ??
  "https://generativelanguage.googleapis.com/v1beta";
export const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
export const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001";

const TIMEOUT_MS = 20_000;

export class GeminiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new GeminiError(
      "Failed to connect to Gemini: GEMINI_API_KEY is not configured",
      503
    );
  }
  return key;
}

function friendlyError(status: number, model: string): string {
  switch (status) {
    case 503:
      return "Failed to connect to Gemini: the service is temporarily overloaded or unavailable. Please try again in a moment.";
    case 404:
      return `Gemini model "${model}" was not found. Check the model setting.`;
    case 429:
      return "Gemini rate limit reached. Please wait a bit and try again.";
    case 400:
    case 401:
    case 403:
      return "Gemini rejected the request. Check that GEMINI_API_KEY is valid and has access to the configured model.";
    default:
      return `Gemini returned an unexpected error (HTTP ${status}). Please try again.`;
  }
}

async function post<T>(model: string, method: string, body: unknown): Promise<T> {
  const key = apiKey();
  let response: Response;
  try {
    response = await fetch(`${GEMINI_BASE_URL}/models/${model}:${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    const msg = isTimeout
      ? `request timed out after ${TIMEOUT_MS / 1000} seconds. Please try again.`
      : err instanceof Error
        ? err.message
        : "Unknown error";
    throw new GeminiError(`Failed to connect to Gemini: ${msg}`, 503);
  }

  if (!response.ok) {
    console.error(`Gemini API ${response.status}: ${await response.text()}`);
    throw new GeminiError(friendlyError(response.status, model), response.status);
  }
  return (await response.json()) as T;
}

export type EmbeddingTask = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/** Embeds a batch of texts in a single API call. */
export async function embedTexts(
  texts: string[],
  taskType: EmbeddingTask
): Promise<number[][]> {
  const data = await post<{ embeddings?: { values: number[] }[] }>(
    EMBEDDING_MODEL,
    "batchEmbedContents",
    {
      requests: texts.map((text) => ({
        model: `models/${EMBEDDING_MODEL}`,
        content: { parts: [{ text }] },
        taskType,
      })),
    }
  );
  if (!data.embeddings || data.embeddings.length !== texts.length) {
    throw new GeminiError("Gemini returned an invalid embeddings response.", 502);
  }
  return data.embeddings.map((e) => e.values);
}

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  // Gemini may attach thought signatures etc.; these must be sent back unchanged.
  [key: string]: unknown;
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

/** Calls generateContent and returns the first candidate's content (parts may contain function calls). */
export async function generateContent(
  systemPrompt: string,
  contents: GeminiContent[],
  functionDeclarations?: FunctionDeclaration[]
): Promise<GeminiContent> {
  const data = await post<{ candidates?: { content?: GeminiContent }[] }>(
    GEMINI_MODEL,
    "generateContent",
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      ...(functionDeclarations ? { tools: [{ functionDeclarations }] } : {}),
    }
  );
  return data.candidates?.[0]?.content ?? { role: "model", parts: [] };
}

export function textOf(content: GeminiContent): string {
  return content.parts.map((p) => p.text ?? "").join("").trim();
}

export async function generateText(
  systemPrompt: string,
  contents: GeminiContent[]
): Promise<string> {
  return textOf(await generateContent(systemPrompt, contents));
}
