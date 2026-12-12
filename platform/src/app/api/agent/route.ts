import { NextRequest, NextResponse } from "next/server";
import { ChatRequestBody } from "@/lib/types";
import { GeminiError } from "@/lib/gemini";
import { runAgent } from "@/lib/agent/agent";

export async function POST(request: NextRequest) {
  const { message, history = [] } = (await request.json()) as ChatRequestBody;

  if (typeof message !== "string" || !message.trim()) {
    return NextResponse.json({ error: "message is required" }, { status: 400 });
  }

  try {
    const { reply, trace } = await runAgent(message, history);
    return NextResponse.json({ reply: { role: "assistant", content: reply }, trace });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 500;
    const error = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error }, { status });
  }
}
