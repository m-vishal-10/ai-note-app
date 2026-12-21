import openai from "@/openai";
import { config } from "@/lib/config";

const BATCH = 64;

/** Embed many texts (batched). Returns vectors in input order + token usage. */
export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; tokens: number }> {
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH).map((t) => t.replace(/\s+/g, " ").slice(0, 8000));
    const res = await openai.embeddings.create({ model: config.embeddingModel, input: batch });
    res.data.sort((a, b) => a.index - b.index).forEach((d) => vectors.push(d.embedding));
    tokens += res.usage?.total_tokens ?? 0;
  }
  return { vectors, tokens };
}

export async function embedQuery(q: string) {
  const { vectors, tokens } = await embedTexts([q]);
  return { vector: vectors[0], tokens };
}

/** pgvector accepts the text form "[0.1,0.2,...]" through PostgREST. */
export const toPgVector = (v: number[]) => `[${v.join(",")}]`;
