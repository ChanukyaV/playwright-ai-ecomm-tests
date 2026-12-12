import { POLICY_DOCUMENTS } from "./documents";
import { Chunk, chunkDocuments } from "./chunker";
import { embedTexts, EMBEDDING_MODEL } from "@/lib/gemini";

export const RAG_TOP_K = Number(process.env.RAG_TOP_K ?? 3);
/** Chunks scoring below this cosine similarity are treated as "not relevant". */
export const RAG_MIN_SCORE = Number(process.env.RAG_MIN_SCORE ?? 0.6);

interface IndexedChunk extends Chunk {
  embedding: number[];
}

export interface RetrievedChunk extends Chunk {
  score: number;
}

// In-memory vector index, built lazily on first use and kept across hot reloads.
declare global {
  var __ragIndex: { model: string; promise: Promise<IndexedChunk[]> } | undefined;
}

function getIndex(): Promise<IndexedChunk[]> {
  if (global.__ragIndex?.model === EMBEDDING_MODEL) return global.__ragIndex.promise;

  const chunks = chunkDocuments(POLICY_DOCUMENTS);
  const promise = embedTexts(
    chunks.map((c) => `${c.docTitle} - ${c.section}\n${c.text}`),
    "RETRIEVAL_DOCUMENT"
  ).then((vectors) => chunks.map((c, i) => ({ ...c, embedding: vectors[i] })));

  global.__ragIndex = { model: EMBEDDING_MODEL, promise };
  // Don't cache failures (e.g. missing key / rate limit) so the next request retries.
  promise.catch(() => {
    if (global.__ragIndex?.promise === promise) global.__ragIndex = undefined;
  });
  return promise;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}

/** Returns the `topK` most similar chunks, best first (no score threshold applied). */
export async function retrieve(
  query: string,
  topK = RAG_TOP_K
): Promise<RetrievedChunk[]> {
  const [index, [queryVector]] = await Promise.all([
    getIndex(),
    embedTexts([query], "RETRIEVAL_QUERY"),
  ]);

  return index
    .map(({ embedding, ...chunk }) => ({
      ...chunk,
      score: Math.round(cosineSimilarity(queryVector, embedding) * 10_000) / 10_000,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
