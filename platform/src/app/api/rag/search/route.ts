import { NextRequest, NextResponse } from "next/server";
import { RAG_MIN_SCORE, retrieve } from "@/lib/rag/retriever";
import { GeminiError } from "@/lib/gemini";

/**
 * Retrieval-only endpoint (no LLM): lets tests evaluate the retriever on its own.
 * GET /api/rag/search?q=can I return earbuds&k=5
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim();
  const k = Number(request.nextUrl.searchParams.get("k") ?? 3);

  if (!q) {
    return NextResponse.json({ error: "q is required" }, { status: 400 });
  }
  if (!Number.isInteger(k) || k < 1 || k > 20) {
    return NextResponse.json(
      { error: "k must be an integer between 1 and 20" },
      { status: 400 }
    );
  }

  try {
    const results = await retrieve(q, k);
    return NextResponse.json({ query: q, minScore: RAG_MIN_SCORE, results });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 500;
    const error = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error }, { status });
  }
}
