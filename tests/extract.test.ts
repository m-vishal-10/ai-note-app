import { describe, expect, it } from "vitest";
import { detectKind, DocumentError, extractText, sanitizeFileName, verifyMagicBytes } from "@/lib/rag/extract";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("file validation", () => {
  it("accepts pdf/docx/txt and rejects others", () => {
    expect(detectKind("a.PDF", "application/pdf")).toBe("pdf");
    expect(detectKind("a.txt", "")).toBe("txt");
    expect(() => detectKind("a.exe", "application/octet-stream")).toThrow(DocumentError);
    expect(() => detectKind("a.pdf", "text/plain")).toThrow(DocumentError);
  });
  it("sanitizes path traversal and odd characters in names", () => {
    expect(sanitizeFileName("../../etc/pass wd?.txt")).toBe("pass wd_.txt");
  });
  it("checks magic bytes, not just the extension", () => {
    expect(() => verifyMagicBytes("pdf", bytes("MZ not a pdf"))).toThrow(DocumentError);
    expect(() => verifyMagicBytes("docx", bytes("not a zip"))).toThrow(DocumentError);
    expect(() => verifyMagicBytes("txt", new Uint8Array([72, 0, 1, 2]))).toThrow(DocumentError);
    expect(() => verifyMagicBytes("pdf", bytes("%PDF-1.7\n"))).not.toThrow();
  });
});

describe("extractText", () => {
  it("extracts plain text", async () => {
    const r = await extractText("txt", bytes("Hello RAG world"));
    expect(r.pages).toEqual(["Hello RAG world"]);
  });
  it("rejects empty text", async () => {
    await expect(extractText("txt", bytes("   \n"))).rejects.toThrow(/No extractable text/);
  });
  it("fails gracefully on a corrupt PDF with a valid header", async () => {
    await expect(extractText("pdf", bytes("%PDF-1.4 garbage"))).rejects.toThrow(DocumentError);
  });
  it("fails gracefully on a corrupt DOCX", async () => {
    await expect(extractText("docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).rejects.toThrow(DocumentError);
  });
});
