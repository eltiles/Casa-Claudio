import { NextRequest, NextResponse } from "next/server";
import { Mistral } from "@mistralai/mistralai";
import { apiUser } from "@/lib/authz";
import { MASTER_MODEL, MASTER_SYSTEM_PROMPT } from "@/lib/master";

type ChatMessage = { role: "user" | "assistant"; content: string };

const MAX_MESSAGES = 50;
const MAX_CONTENT_CHARS = 4000;

function parseMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const messages: ChatMessage[] = [];
  for (const item of raw.slice(-MAX_MESSAGES)) {
    if (typeof item !== "object" || item === null) continue;
    const m = item as Record<string, unknown>;
    if ((m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") continue;
    const content = m.content.slice(0, MAX_CONTENT_CHARS);
    if (content.trim().length === 0) continue;
    messages.push({ role: m.role, content });
  }
  return messages;
}

export async function POST(req: NextRequest) {
  const { user, status } = await apiUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status });

  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) {
    console.error("MISTRAL_API_KEY no configurada en el servidor");
    return NextResponse.json({ error: "MISTRAL_API_KEY_MISSING" }, { status: 500 });
  }

  let body: { messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "BAD_JSON" }, { status: 400 });
  }

  const messages = parseMessages(body.messages);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "MESSAGES_REQUIRED" }, { status: 422 });
  }

  try {
    const client = new Mistral({ apiKey });
    const res = await client.chat.complete({
      model: MASTER_MODEL,
      messages: [
        { role: "system", content: MASTER_SYSTEM_PROMPT },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    });
    const content = res.choices?.[0]?.message?.content;
    const reply =
      typeof content === "string"
        ? content
        : (content ?? [])
            .filter((chunk) => chunk.type === "text")
            .map((chunk) => chunk.text)
            .join("");
    if (!reply) return NextResponse.json({ error: "EMPTY_REPLY" }, { status: 502 });
    return NextResponse.json({ reply });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "MISTRAL_ERROR" }, { status: 502 });
  }
}
