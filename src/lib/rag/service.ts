import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { chunkText, chunkPages, type TextChunk } from "./chunking";
import { embedQuery, embedTexts, toPgVector } from "./embeddings";
import type { Source } from "./prompts";

export const noteTitle = (text: string) =>
  (text.split("\n").find((l) => l.trim()) ?? "Untitled note").replace(/^#+\s*/, "").slice(0, 80);

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

async function insertChunks(
  supabase: SupabaseClient,
  rows: Record<string, unknown>[],
) {
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await supabase.from("chunks").insert(rows.slice(i, i + 100));
    if (error) throw error;
  }
}

/**
 * (Re)index one note. No-op if content is unchanged (hash stored in metadata).
 * Replaces old chunks so embeddings never go stale.
 */
export async function indexNote(
  supabase: SupabaseClient,
  userId: string,
  noteId: string,
  text: string,
): Promise<{ tokens: number; skipped: boolean }> {
  const trimmed = text.trim();
  const h = hash(trimmed);

  const { data: existing } = await supabase
    .from("chunks").select("metadata").eq("note_id", noteId).limit(1);
  if (existing?.[0]?.metadata?.hash === h) return { tokens: 0, skipped: true };

  if (!trimmed) {
    await supabase.from("chunks").delete().eq("note_id", noteId);
    return { tokens: 0, skipped: false };
  }

  const pieces = chunkText(trimmed.slice(0, config.maxNoteChars), {
    size: config.chunkSize, overlap: config.chunkOverlap,
  });
  // Embed first; only swap chunks once embedding succeeded.
  const { vectors, tokens } = await embedTexts(supabase, pieces);
  const title = noteTitle(trimmed);

  await supabase.from("chunks").delete().eq("note_id", noteId);
  await insertChunks(supabase, pieces.map((content, i) => ({
    user_id: userId, source_type: "note", note_id: noteId, chunk_index: i, content,
    metadata: { hash: h, title }, embedding: toPgVector(vectors[i]),
  })));
  return { tokens, skipped: false };
}

/** Index any notes that have no chunks yet (existing notes before this feature). */
export async function ensureNotesIndexed(supabase: SupabaseClient, userId: string, limit = 15) {
  const [{ data: notes }, { data: indexed }] = await Promise.all([
    supabase.from("notes").select("id, text").eq("author_id", userId),
    supabase.from("chunks").select("note_id, metadata").eq("source_type", "note").eq("chunk_index", 0),
  ]);
  const have = new Map((indexed ?? []).map((r) => [r.note_id, r.metadata?.hash]));
  // missing (never indexed) or stale (content changed since last successful index)
  const missing = (notes ?? [])
    .filter((n) => n.text?.trim() && have.get(n.id) !== hash(n.text.trim()))
    .slice(0, limit);
  let tokens = 0;
  for (const n of missing) tokens += (await indexNote(supabase, userId, n.id, n.text)).tokens;
  return { indexed: missing.length, tokens };
}

/** Chunk + embed + store a document's extracted pages. */
export async function indexDocument(
  supabase: SupabaseClient,
  userId: string,
  documentId: string,
  name: string,
  pages: string[],
) {
  const chunks: TextChunk[] = chunkPages(pages, { size: config.chunkSize, overlap: config.chunkOverlap });
  if (!chunks.length) throw new Error("Document has no text to index.");
  if (chunks.length > config.maxChunksPerDocument) {
    throw Object.assign(new Error(
      `Document is too large to index (${chunks.length} chunks, limit ${config.maxChunksPerDocument}).`,
    ), { userFacing: true });
  }
  const { vectors, tokens } = await embedTexts(supabase, chunks.map((c) => c.content));
  await supabase.from("chunks").delete().eq("document_id", documentId);
  await insertChunks(supabase, chunks.map((c, i) => ({
    user_id: userId, source_type: "document", document_id: documentId, chunk_index: i,
    content: c.content, metadata: { title: name, page: c.page ?? null },
    embedding: toPgVector(vectors[i]),
  })));
  return { chunkCount: chunks.length, tokens };
}

export type RetrieveOpts = {
  types: ("note" | "document")[];
  documentIds?: string[] | null;
  topK?: number;
  minSimilarity?: number;
};

/** Embed the query and run pgvector cosine search (RLS-scoped to the caller). */
export async function retrieve(
  supabase: SupabaseClient,
  query: string,
  opts: RetrieveOpts,
): Promise<{ sources: Source[]; tokens: number }> {
  const { vector, tokens } = await embedQuery(supabase, query);
  const { data, error } = await supabase.rpc("match_chunks", {
    query_embedding: toPgVector(vector),
    match_count: opts.topK ?? config.topK,
    min_similarity: opts.minSimilarity ?? config.minSimilarity,
    source_types: opts.types,
    document_ids: opts.documentIds?.length ? opts.documentIds : null,
  });
  if (error) throw error;

  const rows = (data ?? []) as {
    source_type: "note" | "document"; note_id: string | null; document_id: string | null;
    content: string; metadata: { title?: string; page?: number | null }; similarity: number;
  }[];
  const sources: Source[] = rows.map((r, i) => ({
    n: i + 1,
    type: r.source_type,
    title: r.metadata?.title ?? (r.source_type === "note" ? "Note" : "Document"),
    content: r.content,
    similarity: Math.round(r.similarity * 1000) / 1000,
    noteId: r.note_id ?? undefined,
    documentId: r.document_id ?? undefined,
    page: r.metadata?.page ?? undefined,
  }));
  return { sources, tokens };
}
