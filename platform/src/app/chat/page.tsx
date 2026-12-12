"use client";

import { useState, useRef, useEffect } from "react";
import { ChatMessage } from "@/lib/types";

type ChatMode = "catalog" | "rag" | "agent";

const MODES: {
  id: ChatMode;
  label: string;
  endpoint: string;
  placeholder: string;
  emptyText: string;
  timeoutMs: number;
}[] = [
  {
    id: "catalog",
    label: "Product assistant",
    endpoint: "/api/chat",
    placeholder: "Ask about our products… (Enter to send, Shift+Enter for newline)",
    emptyText: "Ask me anything about our products or shopping!",
    // Server times out Gemini at 20s; give a little headroom before giving up.
    timeoutMs: 25_000,
  },
  {
    id: "rag",
    label: "Policy help (RAG)",
    endpoint: "/api/rag",
    placeholder: "Ask about returns, shipping, payments or warranty… (Enter to send)",
    emptyText: "Ask me about ShopLab's return, shipping, payment or warranty policies!",
    timeoutMs: 45_000,
  },
  {
    id: "agent",
    label: "Shopping agent",
    endpoint: "/api/agent",
    placeholder: "e.g. Add the cheapest wireless earbuds to my cart… (Enter to send)",
    emptyText: "I can search products and add, update or remove items in your cart.",
    // The agent may make several Gemini calls per message.
    timeoutMs: 90_000,
  },
];

interface RagSource {
  id: string;
  docTitle: string;
  section: string;
}

interface AgentToolCall {
  step: number;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
}

interface UiMessage extends ChatMessage {
  sources?: RagSource[];
  toolCalls?: AgentToolCall[];
}

interface ChatApiResponse {
  reply?: ChatMessage;
  sources?: RagSource[];
  trace?: { toolCalls?: AgentToolCall[] };
  error?: string;
}

export default function ChatPage() {
  const [mode, setMode] = useState<ChatMode>("catalog");
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const activeMode = MODES.find((m) => m.id === mode)!;

  function switchMode(next: ChatMode) {
    if (next === mode || loading) return;
    setMode(next);
    setMessages([]);
    setError(null);
  }

  async function handleSend() {
    const text = input.trim();
    if (!text || loading) return;

    const userMessage: UiMessage = { role: "user", content: text };
    const updatedHistory = [...messages, userMessage];
    setMessages(updatedHistory);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const history: ChatMessage[] = messages.map(({ role, content }) => ({ role, content }));
      const res = await fetch(activeMode.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, history }),
        signal: AbortSignal.timeout(activeMode.timeoutMs),
      });

      let data: ChatApiResponse = {};
      try {
        data = (await res.json()) as ChatApiResponse;
      } catch {
        // Non-JSON body (e.g. proxy error page) — fall through to generic error.
      }

      if (!res.ok || !data.reply) {
        setError(
          data.error ?? `Failed to get a response (HTTP ${res.status}). Please try again.`
        );
        return;
      }

      setMessages([
        ...updatedHistory,
        { ...data.reply, sources: data.sources, toolCalls: data.trace?.toolCalls },
      ]);
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      setError(
        timedOut
          ? "The chat service took too long to respond. Please try again."
          : "Could not connect to the chat service."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  return (
    <main
      className="max-w-3xl mx-auto px-6 py-8 w-full flex flex-col"
      style={{ height: "calc(100vh - 64px)" }}
      data-testid="chat-page"
    >
      <h1
        className="text-2xl font-bold text-gray-900 mb-4 flex-shrink-0"
        data-testid="chat-title"
      >
        AI Shopping Assistant
      </h1>

      <div className="flex gap-2 mb-4 flex-shrink-0" data-testid="chat-mode-switch">
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => switchMode(m.id)}
            disabled={loading}
            aria-pressed={mode === m.id}
            className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-colors ${
              mode === m.id
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-gray-700 border-gray-300 hover:border-blue-400"
            }`}
            data-testid={`chat-mode-${m.id}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div
        className="flex-1 overflow-y-auto flex flex-col gap-3 bg-gray-50 rounded-2xl p-4 border border-gray-200 mb-4 min-h-0"
        data-testid="chat-messages"
      >
        {messages.length === 0 && !loading && (
          <div
            className="flex-1 flex items-center justify-center"
            data-testid="chat-empty"
          >
            <div className="text-center select-none">
              <p className="text-5xl mb-3">🤖</p>
              <p className="text-gray-500 text-sm">{activeMode.emptyText}</p>
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            data-testid={`message-${msg.role}`}
          >
            <div
              className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                msg.role === "user"
                  ? "bg-blue-600 text-white rounded-br-sm"
                  : "bg-white border border-gray-200 text-gray-800 rounded-bl-sm"
              }`}
              data-testid="message-bubble"
            >
              {msg.content}
              {msg.sources && msg.sources.length > 0 && (
                <div
                  className="mt-2 pt-2 border-t border-gray-100 flex flex-wrap gap-1"
                  data-testid="message-sources"
                >
                  {msg.sources.map((s) => (
                    <span
                      key={s.id}
                      title={`${s.docTitle} - ${s.section}`}
                      className="text-xs bg-gray-100 text-gray-600 rounded px-2 py-0.5"
                      data-testid="message-source"
                      data-source-id={s.id}
                    >
                      {s.docTitle} › {s.section}
                    </span>
                  ))}
                </div>
              )}
              {msg.toolCalls && msg.toolCalls.length > 0 && (
                <div
                  className="mt-2 pt-2 border-t border-gray-100 flex flex-col gap-1"
                  data-testid="message-tool-calls"
                >
                  {msg.toolCalls.map((t, j) => (
                    <code
                      key={j}
                      className={`text-xs rounded px-2 py-0.5 ${
                        t.ok ? "bg-gray-100 text-gray-600" : "bg-red-50 text-red-600"
                      }`}
                      data-testid="message-tool-call"
                      data-tool-name={t.name}
                      data-tool-ok={String(t.ok)}
                    >
                      🔧 {t.name}({JSON.stringify(t.args)}){t.ok ? "" : " ✗"}
                    </code>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex justify-start" data-testid="chat-loading">
            <div className="bg-white border border-gray-200 rounded-2xl rounded-bl-sm px-4 py-3">
              <span className="text-gray-500 text-sm">Thinking…</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {error && (
        <div
          className="mb-3 px-4 py-2 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm flex-shrink-0"
          data-testid="chat-error"
        >
          {error}
        </div>
      )}

      <div
        className="flex gap-2 flex-shrink-0"
        data-testid="chat-input-area"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={activeMode.placeholder}
          rows={2}
          className="flex-1 resize-none border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-blue-500 transition-colors"
          data-testid="chat-input"
        />
        <button
          onClick={() => void handleSend()}
          disabled={!input.trim() || loading}
          className="bg-blue-600 text-white px-6 rounded-xl font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
          data-testid="send-message-btn"
        >
          Send
        </button>
      </div>
    </main>
  );
}
