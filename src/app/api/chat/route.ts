import { z } from "zod";
import type { ChatCompletionMessageParam } from "openai/resources/index.mjs";
import openai from "@/openai";
import { ApiError, errorResponse, requireUser } from "@/lib/api";
import { config } from "@/lib/config";
import { enforceRateLimit, enforceTokenBudget, recordTokens } from "@/lib/limits";
import { buildRagSystem, GENERAL_SYSTEM, NO_SOURCES_MESSAGE, type Source } from "@/lib/rag/prompts";
import { ensureNotesIndexed, retrieve } from "@/lib/rag/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(config.maxMessageChars),
  mode: z.enum(["general", "notes", "documents"]),
  documentIds: z.array(z.string().uuid()).max(20).optional(),
});

const enc = new TextEncoder();
const line = (o: unknown) => enc.encode(JSON.stringify(o) + "\n");

export async function POST(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, `Invalid request: message must be 1-${config.maxMessageChars} characters.`);
    const { message, mode, documentIds } = parsed.data;

    await enforceRateLimit(supabase, "chat", config.chatPerMinute, 60);
    await enforceTokenBudget(supabase);

    // Session: reuse (ownership enforced by RLS) or create.
    let sessionId = parsed.data.sessionId;
    let history: ChatCompletionMessageParam[] = [];
    if (sessionId) {
      const { data: s } = await supabase.from("chat_sessions").select("id").eq("id", sessionId).maybeSingle();
      if (!s) throw new ApiError(404, "Chat not found.");
      const { data: prev } = await supabase
        .from("chat_messages").select("role, content").eq("session_id", sessionId)
        .order("created_at", { ascending: false }).limit(config.historyMessages);
      history = (prev ?? []).reverse().map((m) => ({ role: m.role, content: m.content }) as ChatCompletionMessageParam);
      await supabase.from("chat_sessions").update({ mode, updated_at: new Date().toISOString() }).eq("id", sessionId);
    } else {
      const { data: s, error } = await supabase.from("chat_sessions")
        .insert({ user_id: user.id, mode, title: message.slice(0, 60) }).select("id").single();
      if (error) throw error;
      sessionId = s.id as string;
    }
    const sid = sessionId!;

    await supabase.from("chat_messages").insert({ session_id: sid, user_id: user.id, role: "user", content: message });

    // ---- Retrieval (RAG modes) ----
    let sources: Source[] = [];
    let embedTokens = 0;
    if (mode !== "general") {
      if (mode === "notes") embedTokens += (await ensureNotesIndexed(supabase, user.id)).tokens;
      const lastUser = [...history].reverse().find((m) => m.role === "user")?.content;
      // Short follow-ups ("what about the second one?") need the prior question for retrieval.
      const query = message.length < 60 && typeof lastUser === "string" ? `${lastUser}\n${message}` : message;
      const r = await retrieve(supabase, query, {
        types: [mode === "notes" ? "note" : "document"],
        documentIds: mode === "documents" ? documentIds : null,
      });
      sources = r.sources;
      embedTokens += r.tokens;
    }

    const stream = new ReadableStream({
      async start(controller) {
        let answer = "";
        let usedTokens = embedTokens;
        const send = (o: unknown) => controller.enqueue(line(o));
        try {
          send({ type: "meta", sessionId: sid, mode, sources });

          if (mode !== "general" && sources.length === 0) {
            answer = NO_SOURCES_MESSAGE(mode);
            send({ type: "delta", text: answer });
          } else {
            const system = mode === "general" ? GENERAL_SYSTEM : buildRagSystem(mode, sources);
            const completion = await openai.chat.completions.create(
              {
                model: config.chatModel,
                stream: true,
                stream_options: { include_usage: true },
                max_tokens: config.maxOutputTokens,
                temperature: mode === "general" ? 0.7 : 0.1,
                messages: [{ role: "system", content: system }, ...history, { role: "user", content: message }],
              },
              { signal: request.signal },
            );
            for await (const part of completion) {
              const t = part.choices[0]?.delta?.content;
              if (t) { answer += t; send({ type: "delta", text: t }); }
              if (part.usage) usedTokens += part.usage.total_tokens;
            }
          }
          const { data: saved } = await supabase.from("chat_messages")
            .insert({ session_id: sid, user_id: user.id, role: "assistant", content: answer, sources })
            .select("id").single();
          send({ type: "done", messageId: saved?.id });
        } catch (e) {
          console.error("chat stream error:", e);
          const status = (e as { status?: number }).status;
          const msg = status === 429 ? "The AI provider is busy or over quota. Please try again shortly."
            : status === 401 ? "AI provider is not configured correctly."
            : "The AI response failed. Please try again.";
          if (answer) {
            await supabase.from("chat_messages").insert({ session_id: sid, user_id: user.id, role: "assistant", content: answer, sources });
          }
          send({ type: "error", message: msg });
        } finally {
          await recordTokens(supabase, user.id, "chat", usedTokens).catch(() => {});
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
