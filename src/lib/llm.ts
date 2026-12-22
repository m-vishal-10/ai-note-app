import "server-only";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/index.mjs";
import { getVercelOidcToken } from "@vercel/oidc";
import { config } from "@/lib/config";

/**
 * Chat LLM access through any OpenAI-compatible endpoint, with an ordered
 * fallback chain (first that is configured and answers wins):
 *
 *  1. LLM_API_KEY set      -> LLM_BASE_URL (default: Vercel AI Gateway) with that key.
 *  2. Running on Vercel    -> Vercel AI Gateway authenticated by the deployment's
 *                             OIDC token (no key to manage; uses the team's free credits).
 *  3. Always (unless LLM_FALLBACK=off) -> Pollinations' free anonymous endpoint.
 *     It needs no key but is rate limited per IP and its streaming route is
 *     unreliable, so it is called non-streaming.
 */

const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1";
const POLLINATIONS_URL = "https://text.pollinations.ai/v1";

type Provider = {
  name: string;
  client: OpenAI;
  model: string;
  canStream: boolean;
  maxPromptChars?: number; // provider-side prompt size cap
  maxOutputTokens?: number;
};

export type ChatParams = {
  messages: ChatCompletionMessageParam[];
  temperature?: number;
  maxTokens?: number;
};

async function gatewayToken(): Promise<string | null> {
  if (process.env.AI_GATEWAY_API_KEY) return process.env.AI_GATEWAY_API_KEY;
  try {
    return await getVercelOidcToken();
  } catch {
    return null; // not on Vercel (or no linked project locally)
  }
}

async function providers(): Promise<Provider[]> {
  const list: Provider[] = [];
  if (process.env.LLM_API_KEY) {
    list.push({
      name: "custom",
      client: new OpenAI({ apiKey: process.env.LLM_API_KEY, baseURL: process.env.LLM_BASE_URL || GATEWAY_URL }),
      model: config.chatModel,
      canStream: true,
    });
  } else {
    const token = await gatewayToken();
    if (token) {
      list.push({
        name: "vercel-ai-gateway",
        client: new OpenAI({ apiKey: token, baseURL: GATEWAY_URL }),
        model: config.chatModel,
        canStream: true,
      });
    }
  }
  if (process.env.LLM_FALLBACK !== "off") {
    list.push({
      name: "pollinations",
      client: new OpenAI({
        apiKey: "anonymous",
        baseURL: POLLINATIONS_URL,
        // Anonymous API: never send a bearer token.
        fetch: (url, init) => {
          const headers = new Headers(init?.headers);
          headers.delete("authorization");
          return fetch(url, { ...init, headers });
        },
        maxRetries: 0,
      }),
      model: config.fallbackChatModel,
      canStream: false,
      maxPromptChars: 15_000, // Pollinations rejects prompts over ~16k chars
      maxOutputTokens: 1500,
    });
  }
  return list;
}

/**
 * Shrinks the conversation to fit a provider's prompt cap: drops the oldest
 * history first, then trims the system prompt (retrieved sources) from the end.
 * The latest user message is always kept.
 */
function fitMessages(messages: ChatCompletionMessageParam[], maxChars?: number): ChatCompletionMessageParam[] {
  if (!maxChars) return messages;
  const size = (m: ChatCompletionMessageParam) => (typeof m.content === "string" ? m.content.length : 0);
  const total = (ms: ChatCompletionMessageParam[]) => ms.reduce((n, m) => n + size(m), 0);
  const system: ChatCompletionMessageParam | null = messages[0]?.role === "system" ? messages[0] : null;
  const last = messages[messages.length - 1];
  let history = messages.slice(system ? 1 : 0, -1);
  while (history.length && total([...(system ? [system] : []), ...history, last]) > maxChars) history = history.slice(1);
  let sys: ChatCompletionMessageParam | null = system;
  const overflow = total([...(sys ? [sys] : []), ...history, last]) - maxChars;
  if (sys && overflow > 0 && typeof sys.content === "string") {
    sys = { ...sys, content: sys.content.slice(0, Math.max(500, sys.content.length - overflow)) } as ChatCompletionMessageParam;
  }
  return [...(sys ? [sys] : []), ...history, last];
}

const outputCap = (p: Provider, requested?: number) =>
  Math.min(requested ?? config.maxOutputTokens, p.maxOutputTokens ?? Infinity);

/** Errors worth trying the next provider for (auth/quota/outage), not bad input. */
function shouldFallBack(e: unknown) {
  const status = (e as { status?: number })?.status;
  if (status === undefined) return true; // network / connection error
  return [401, 402, 403, 404, 408, 409, 429].includes(status) || status >= 500;
}

async function withFallback<T>(fn: (p: Provider) => Promise<T>): Promise<T> {
  const list = await providers();
  if (!list.length) throw Object.assign(new Error("No LLM provider is configured."), { status: 401 });
  let lastError: unknown;
  for (const p of list) {
    try {
      return await fn(p);
    } catch (e) {
      lastError = e;
      console.warn(`LLM provider "${p.name}" failed:`, (e as Error)?.message);
      if (!shouldFallBack(e)) break;
    }
  }
  throw lastError;
}

/** One-shot completion. Returns text + total tokens (0 if the provider omits usage). */
export async function chatCompletion(params: ChatParams): Promise<{ text: string; tokens: number }> {
  return withFallback(async (p) => {
    const res = await p.client.chat.completions.create({
      model: p.model,
      messages: fitMessages(params.messages, p.maxPromptChars),
      temperature: params.temperature,
      max_tokens: outputCap(p, params.maxTokens),
    });
    const text = res.choices[0]?.message?.content ?? "";
    if (!text.trim()) throw Object.assign(new Error("Empty completion"), { status: 502 });
    return { text, tokens: res.usage?.total_tokens ?? 0 };
  });
}

export type StreamPart = { text?: string; tokens?: number };

/**
 * Streaming completion. Falls back before the first token only; once text is
 * flowing, a failure surfaces to the caller. Providers that cannot stream yield
 * their full answer as a single part.
 */
export async function chatStream(params: ChatParams, signal?: AbortSignal): Promise<AsyncIterable<StreamPart>> {
  return withFallback(async (p): Promise<AsyncIterable<StreamPart>> => {
    const base = {
      model: p.model,
      messages: fitMessages(params.messages, p.maxPromptChars),
      temperature: params.temperature,
      max_tokens: outputCap(p, params.maxTokens),
    };
    if (!p.canStream) {
      const res = await p.client.chat.completions.create({ ...base, stream: false }, { signal });
      const text = res.choices[0]?.message?.content ?? "";
      if (!text.trim()) throw Object.assign(new Error("Empty completion"), { status: 502 });
      return (async function* () {
        yield { text, tokens: res.usage?.total_tokens ?? 0 };
      })();
    }
    const stream = await p.client.chat.completions.create(
      { ...base, stream: true, stream_options: { include_usage: true } },
      { signal },
    );
    return (async function* () {
      for await (const part of stream) {
        yield { text: part.choices[0]?.delta?.content ?? undefined, tokens: part.usage?.total_tokens };
      }
    })();
  });
}
