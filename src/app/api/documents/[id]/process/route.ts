import { NextResponse } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/api";
import { config } from "@/lib/config";
import { enforceRateLimit, enforceTokenBudget, recordTokens } from "@/lib/limits";
import { detectKind, DocumentError, extractText } from "@/lib/rag/extract";
import { indexDocument } from "@/lib/rag/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const STALE_PROCESSING_MS = 5 * 60_000;

/** Step 2 of upload: download from private storage → extract → chunk → embed → store.
 *  Runs inline (≤10 MB / ≤400 chunks fits comfortably in one serverless invocation). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let docId: string | undefined;
  let supabase: Awaited<ReturnType<typeof requireUser>>["supabase"] | undefined;
  try {
    ({ id: docId } = await params);
    const auth = await requireUser();
    supabase = auth.supabase;
    const { user } = auth;

    const { data: doc } = await supabase.from("documents").select("*").eq("id", docId).maybeSingle();
    if (!doc) throw new ApiError(404, "Document not found.");
    // A run killed by the function timeout leaves status "processing" forever; allow a retry
    // once it is clearly stale (well past maxDuration).
    const stale = Date.now() - new Date(doc.updated_at).getTime() > STALE_PROCESSING_MS;
    if (doc.status === "processing" && !stale) throw new ApiError(409, "Document is already being processed.");
    await enforceRateLimit(supabase, "process", config.aiPerMinute, 60);
    await enforceTokenBudget(supabase);

    await supabase.from("documents").update({ status: "processing", error: null }).eq("id", docId);

    const { data: blob, error: dlErr } = await supabase.storage.from("documents").download(doc.storage_path);
    if (dlErr || !blob) throw new DocumentError("Uploaded file could not be found in storage.");
    const buf = new Uint8Array(await blob.arrayBuffer());

    const kind = detectKind(doc.name, doc.mime_type);
    const { pages } = await extractText(kind, buf);
    const { chunkCount, tokens } = await indexDocument(supabase, user.id, docId, doc.name, pages);
    await recordTokens(supabase, user.id, "embed", tokens);

    await supabase.from("documents").update({ status: "ready", chunk_count: chunkCount, error: null }).eq("id", docId);
    return NextResponse.json({ ok: true, chunkCount });
  } catch (e) {
    const userFacing = e instanceof DocumentError || (e as { userFacing?: boolean })?.userFacing;
    if (supabase && docId && !(e instanceof ApiError)) {
      await supabase.from("documents").update({
        status: "failed",
        error: userFacing ? (e as Error).message : "Processing failed. Please try again.",
      }).eq("id", docId);
    }
    return errorResponse(userFacing ? new ApiError(422, (e as Error).message) : e);
  }
}
