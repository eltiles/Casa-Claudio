"use client";

import { useEffect, useRef, useState } from "react";

type ChatMessage = { role: "user" | "assistant"; content: string };

export default function MasterChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    setError(null);
    const next: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(String(data.error ?? "ERROR"));
      setMessages([...next, { role: "assistant", content: String(data.reply) }]);
    } catch (err) {
      setMessages(messages);
      setError(err instanceof Error ? err.message : "ERROR");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card">
      <div className="chat-log">
        {messages.length === 0 && (
          <div className="msg assistant">
            Hola, soy el Máster. Pega aquí el manual del juego y las fichas de los personajes (y la
            aventura, si la hay), dime el tono, la personalidad que prefieres y el número de jugadores, y
            empezamos la sesión.
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.content}
          </div>
        ))}
        {loading && <div className="msg assistant">El Máster está escribiendo…</div>}
        <div ref={bottomRef} />
      </div>
      {error && <div className="alert error">Error: {error}</div>}
      <form className="chat-form" onSubmit={send}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Escribe tu mensaje o pega el manual/fichas…"
          disabled={loading}
        />
        <button type="submit" disabled={loading || input.trim().length === 0}>
          Enviar
        </button>
      </form>
    </div>
  );
}
