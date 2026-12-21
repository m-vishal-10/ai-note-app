import { config, ALLOWED_UPLOAD_TYPES } from "@/lib/config";

export type FileKind = "pdf" | "docx" | "txt";
export type Extracted = { pages: string[]; kind: FileKind };

export class DocumentError extends Error {}

const EXT_TO_KIND: Record<string, FileKind> = { pdf: "pdf", docx: "docx", txt: "txt" };

export function detectKind(name: string, mime: string): FileKind {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const kind = EXT_TO_KIND[ext];
  if (!kind) throw new DocumentError("Unsupported file type. Upload a PDF, DOCX or TXT file.");
  const allowed = ALLOWED_UPLOAD_TYPES[kind];
  // Browsers sometimes send an empty/odd mime for txt; only reject clear mismatches.
  if (mime && mime !== allowed && mime !== "application/octet-stream") {
    throw new DocumentError("File type does not match its extension.");
  }
  return kind;
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, " ").slice(0, 120) || "file";
}

/** Verify file content matches the claimed type (not just the extension). */
export function verifyMagicBytes(kind: FileKind, buf: Uint8Array) {
  if (kind === "pdf") {
    const head = new TextDecoder("latin1").decode(buf.slice(0, 1024));
    if (!head.includes("%PDF-")) throw new DocumentError("File is not a valid PDF.");
  } else if (kind === "docx") {
    if (!(buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) {
      throw new DocumentError("File is not a valid DOCX.");
    }
  } else {
    // text: reject binary content (NUL bytes)
    if (buf.slice(0, 4096).includes(0)) throw new DocumentError("File is not a plain text file.");
  }
}

function clean(s: string) {
  // strip control chars (keep \n \t) that break Postgres text / confuse LLMs
  return s.replace(/\u0000/g, "").replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
}

/** Extract text. Returns one entry per page for PDFs, a single entry otherwise. */
export async function extractText(kind: FileKind, buf: Uint8Array): Promise<Extracted> {
  if (buf.byteLength > config.maxUploadBytes) throw new DocumentError("File is larger than 10 MB.");
  verifyMagicBytes(kind, buf);

  let pages: string[];
  try {
    if (kind === "pdf") {
      const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const res = await pdfText(pdf, { mergePages: false });
      pages = res.text;
    } else if (kind === "docx") {
      const mammoth = await import("mammoth");
      const res = await mammoth.extractRawText({ buffer: Buffer.from(buf) });
      pages = [res.value];
    } else {
      pages = [new TextDecoder("utf-8").decode(buf)];
    }
  } catch (e) {
    if (e instanceof DocumentError) throw e;
    throw new DocumentError("Could not read this file. It may be corrupted or password-protected.");
  }

  pages = pages.map(clean);
  let total = 0;
  const capped: string[] = [];
  for (const p of pages) {
    if (total >= config.maxExtractedChars) break;
    const slice = p.slice(0, config.maxExtractedChars - total);
    total += slice.length;
    capped.push(slice);
  }
  if (!capped.some((p) => p.trim())) {
    throw new DocumentError("No extractable text found (scanned/image-only files are not supported).");
  }
  return { pages: capped, kind };
}
