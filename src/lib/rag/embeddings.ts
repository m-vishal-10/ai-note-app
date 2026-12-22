import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { ApiError } from "@/lib/api";

/**
 * Embeddings come from the `embed` Supabase Edge Function, which runs the
 * open-source gte-small model inside Supabase (no external API, no key).
 * The caller's own session token authenticates the request.
 */
const BATCH = 16; // keeps each function call well inside the Edge Function CPU budget
const CONCURRENCY = 4;
const MAX_CHARS = 2000; // gte-small reads at most 512 tokens; chunks are ~1000 chars

async function embedBatch(supabase: SupabaseClient, token: string, input: string[]): Promise<number[][]> {
  const { data, error } = await supabase.functions.invoke<{ embeddings: number[][] }>("embed", {
    body: { input },
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) throw Object.assign(new Error(`Embedding service failed: ${error.message}`), { status: 502 });
  const vectors = data?.embeddings;
  if (!vectors || vectors.length !== input.length || vectors.some((v) => v.length !== config.embeddingDimensions)) {
    throw Object.assign(new Error("Embedding service returned an unexpected result."), { status: 502 });
  }
  return vectors;
}

/** Embed many texts. Returns vectors in input order. `tokens` is 0: the model is free. */
export async function embedTexts(
  supabase: SupabaseClient,
  texts: string[],
): Promise<{ vectors: number[][]; tokens: number }> {
  if (!texts.length) return { vectors: [], tokens: 0 };
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new ApiError(401, "You must be logged in.");

  const clean = texts.map((t) => t.replace(/\s+/g, " ").trim().slice(0, MAX_CHARS) || " ");
  const batches: string[][] = [];
  for (let i = 0; i < clean.length; i += BATCH) batches.push(clean.slice(i, i + BATCH));

  const results: number[][][] = new Array(batches.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, batches.length) }, async () => {
      while (next < batches.length) {
        const i = next++;
        results[i] = await embedBatch(supabase, session.access_token, batches[i]);
      }
    }),
  );
  return { vectors: results.flat(), tokens: 0 };
}

export async function embedQuery(supabase: SupabaseClient, q: string) {
  const { vectors, tokens } = await embedTexts(supabase, [q]);
  return { vector: vectors[0], tokens };
}

/** pgvector accepts the text form "[0.1,0.2,...]" through PostgREST. */
export const toPgVector = (v: number[]) => `[${v.join(",")}]`;
