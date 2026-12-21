import { describe, expect, it } from "vitest";
import { chunkPages, chunkText } from "@/lib/rag/chunking";

describe("chunkText", () => {
  it("returns [] for empty input", () => expect(chunkText("  \n ")).toEqual([]));
  it("keeps short text as a single chunk", () => expect(chunkText("Hello world.")).toEqual(["Hello world."]));
  it("respects the size limit (+ small overlap slack) and loses no words", () => {
    const text = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} talks about topic ${i % 7}.`).join(" ");
    const chunks = chunkText(text, { size: 500, overlap: 80 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(500 + 80);
    const joined = chunks.join(" ");
    for (let i = 0; i < 400; i += 37) expect(joined).toContain(`Sentence number ${i} `);
  });
  it("overlaps consecutive chunks", () => {
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const [a, b] = chunkText(text, { size: 300, overlap: 60 });
    const tailWord = a.split(" ").slice(-2)[0];
    expect(b).toContain(tailWord);
  });
  it("splits a single huge token run without hanging", () => {
    const chunks = chunkText("x".repeat(5000), { size: 1000, overlap: 100 });
    expect(chunks.length).toBeGreaterThanOrEqual(5);
  });
  it("prefers paragraph boundaries", () => {
    const p1 = "A".repeat(400), p2 = "B".repeat(400), p3 = "C".repeat(400);
    const chunks = chunkText(`${p1}\n\n${p2}\n\n${p3}`, { size: 900, overlap: 50 });
    expect(chunks[0]).toContain("A");
    expect(chunks[0]).toContain("B");
  });
  it("rejects overlap >= size", () => expect(() => chunkText("abc", { size: 10, overlap: 10 })).toThrow());
});

describe("chunkPages", () => {
  it("tags page numbers and numbers chunks sequentially", () => {
    const out = chunkPages(["Page one text.", "", "Page three text."]);
    expect(out.map((c) => c.page)).toEqual([1, 3]);
    expect(out.map((c) => c.index)).toEqual([0, 1]);
  });
});
