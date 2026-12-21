import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, errorResponse, requireUser } from "@/lib/api";
import { config } from "@/lib/config";
import { enforceRateLimit, enforceTokenBudget, recordTokens } from "@/lib/limits";
import { ensureNotesIndexed, retrieve } from "@/lib/rag/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  query: z.string().trim().min(2).max(500),
  scope: z.enum(["all", "notes", "documents"]).default("all"),
});

export async function POST(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Enter a search query (2-500 characters).");
    const { query, scope } = parsed.data;

    await enforceRateLimit(supabase, "search", config.searchPerMinute, 60);
    await enforceTokenBudget(supabase);

    let tokens = 0;
    if (scope !== "documents") tokens += (await ensureNotesIndexed(supabase, user.id)).tokens;
    const r = await retrieve(supabase, query, {
      types: scope === "all" ? ["note", "document"] : [scope === "notes" ? "note" : "document"],
      topK: 12,
      minSimilarity: 0.25,
    });
    tokens += r.tokens;
    await recordTokens(supabase, user.id, "search", tokens);
    return NextResponse.json({ results: r.sources });
  } catch (e) {
    return errorResponse(e);
  }
}
