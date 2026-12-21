export type ChunkOptions = { size: number; overlap: number };
export type TextChunk = { content: string; index: number; page?: number };

const SEPARATORS = ["\n\n", "\n", ". ", "? ", "! ", "; ", ", ", " "];

/** Recursively split text at the most natural boundary so pieces are <= size. */
function splitRecursive(text: string, size: number, seps: string[]): string[] {
  if (text.length <= size) return [text];
  const sep = seps.find((s) => text.includes(s));
  if (!sep) {
    const out: string[] = [];
    for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
    return out;
  }
  const rest = seps.slice(seps.indexOf(sep) + 1);
  const parts = text.split(sep);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const piece = parts[i] + (i < parts.length - 1 ? sep : "");
    if (piece.length > size) out.push(...splitRecursive(piece, size, rest));
    else out.push(piece);
  }
  return out;
}

/**
 * Split text into overlapping chunks of roughly `size` characters, preferring
 * paragraph > line > sentence > word boundaries.
 */
export function chunkText(
  input: string,
  { size, overlap }: ChunkOptions = { size: 1000, overlap: 150 },
): string[] {
  const text = input.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return [];
  if (overlap >= size) throw new Error("overlap must be smaller than size");

  const pieces = splitRecursive(text, size, SEPARATORS);
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + piece.length > size) {
      chunks.push(current.trim());
      // carry the tail of the previous chunk forward as overlap
      const tail = current.slice(-overlap);
      const cut = tail.search(/\s/);
      current = (cut >= 0 && cut < tail.length - 1 ? tail.slice(cut + 1) : tail) + piece;
    } else {
      current += piece;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

/** Chunk a list of pages, keeping the page number on every chunk. */
export function chunkPages(pages: string[], opts?: ChunkOptions): TextChunk[] {
  const out: TextChunk[] = [];
  pages.forEach((p, i) => {
    for (const content of chunkText(p, opts)) {
      out.push({ content, index: out.length, page: i + 1 });
    }
  });
  return out;
}
