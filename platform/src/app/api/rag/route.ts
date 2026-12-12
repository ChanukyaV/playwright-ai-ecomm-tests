import { NextRequest, NextResponse } from "next/server";
import { ChatRequestBody } from "@/lib/types";
import { RAG_MIN_SCORE, RAG_TOP_K, RetrievedChunk, retrieve } from "@/lib/rag/retriever";
import {
  EMBEDDING_MODEL,
  GEMINI_MODEL,
  GeminiContent,
  GeminiError,
  generateText,
} from "@/lib/gemini";

const NO_ANSWER_REPLY =
  "I couldn't find information about that in ShopLab's policies (returns, shipping, payments, warranty). Please contact ShopLab support for help.";

function buildSystemPrompt(chunks: RetrievedChunk[]): string {
  const context = chunks
    .map((c) => `[${c.id}] ${c.docTitle} - ${c.section}\n${c.text}`)
    .join("\n\n");

  return `You are ShopLab's customer policy assistant. Answer questions about returns, refunds, shipping, payments, and warranty.

STRICT RULES:
- Answer ONLY using the CONTEXT below. Do not use outside knowledge and never invent numbers, fees, or time frames.
- If the CONTEXT does not contain the answer, reply exactly: "${NO_ANSWER_REPLY}"
- Be concise (at most 4 sentences).
- End the answer with the ids of the sections you used, e.g. "Sources: [returns#return-window]".

CONTEXT:
${context}`;
}

export async function POST(request: NextRequest) {
  const { message, history = [] } = (await request.json()) as ChatRequestBody;

  if (typeof message !== "string" || !message.trim()) {
    return NextResponse.json({ error: "message is required" }, { status: 400 });
  }

  try {
    // 1. Retrieve: embed the question and find the most similar policy chunks.
    const candidates = await retrieve(message);
    const used = candidates.filter((c) => c.score >= RAG_MIN_SCORE);

    // 2. Generate: only call the LLM when something relevant was retrieved.
    let content = NO_ANSWER_REPLY;
    if (used.length > 0) {
      const contents: GeminiContent[] = [
        ...history.map((m) => ({
          role: (m.role === "assistant" ? "model" : "user") as "user" | "model",
          parts: [{ text: m.content }],
        })),
        { role: "user", parts: [{ text: message }] },
      ];
      content = (await generateText(buildSystemPrompt(used), contents)) || NO_ANSWER_REPLY;
    }

    return NextResponse.json({
      reply: { role: "assistant", content },
      sources: used.map(({ id, docTitle, section }) => ({ id, docTitle, section })),
      // Debug trace for test assertions (retrieval quality, grounding, thresholds).
      trace: {
        query: message,
        topK: RAG_TOP_K,
        minScore: RAG_MIN_SCORE,
        embeddingModel: EMBEDDING_MODEL,
        generationModel: GEMINI_MODEL,
        llmCalled: used.length > 0,
        retrieved: candidates.map(({ id, docId, section, score, text }) => ({
          id,
          docId,
          section,
          score,
          used: score >= RAG_MIN_SCORE,
          text,
        })),
      },
    });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 500;
    const error = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error }, { status });
  }
}
