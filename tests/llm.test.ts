import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@vercel/oidc", () => ({ getVercelOidcToken: async () => { throw new Error("no oidc"); } }));

describe("llm provider chain", () => {
  it("falls back to the keyless provider and fits its prompt cap", async () => {
    const calls: { url: string; body: { messages: { content: string }[]; max_tokens: number }; auth: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
      return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "hi" } }], usage: { total_tokens: 7 } }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    });
    const { chatCompletion } = await import("@/lib/llm");
    const big = "x".repeat(20_000);
    const r = await chatCompletion({
      messages: [{ role: "system", content: big }, { role: "user", content: "old" }, { role: "assistant", content: "old" }, { role: "user", content: "question" }],
    });
    expect(r).toEqual({ text: "hi", tokens: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("text.pollinations.ai");
    expect(calls[0].auth).toBeNull(); // anonymous API: no bearer token is sent
    const sent = calls[0].body.messages.map((m) => m.content);
    expect(sent.join("").length).toBeLessThanOrEqual(15_000);
    expect(sent[sent.length - 1]).toBe("question");
    expect(calls[0].body.max_tokens).toBe(1500);
  });
});
