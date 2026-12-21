import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { extractText } from "@/lib/rag/extract";
import { chunkPages } from "@/lib/rag/chunking";

const fx = (n: string) => new Uint8Array(readFileSync(path.join(__dirname, "fixtures", n)));

describe("real file extraction", () => {
  it("extracts a multi-page PDF with page boundaries", async () => {
    const { pages } = await extractText("pdf", fx("handbook.pdf"));
    expect(pages).toHaveLength(3);
    expect(pages[0]).toMatch(/home office stipend is 500 dollars/);
    expect(pages[1]).toMatch(/24 days of paid annual leave/);
    const chunks = chunkPages(pages);
    expect(chunks.find((c) => /24 days/.test(c.content))?.page).toBe(2);
  });
  it("extracts DOCX text", async () => {
    const { pages } = await extractText("docx", fx("falcon.docx"));
    expect(pages[0]).toMatch(/Priya Nair/);
    expect(pages[0]).toMatch(/250,000 euros/);
  });
  it("extracts TXT", async () => {
    const { pages } = await extractText("txt", fx("recipe.txt"));
    expect(pages[0]).toMatch(/pancakes/);
  });
});
