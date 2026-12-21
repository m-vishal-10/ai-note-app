import { NextResponse } from "next/server";
import { ApiError, errorResponse, requireUser } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Delete a document: storage object, row, and (via ON DELETE CASCADE) all its embeddings. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { supabase } = await requireUser();
    const { data: doc } = await supabase.from("documents").select("id, storage_path").eq("id", id).maybeSingle();
    if (!doc) throw new ApiError(404, "Document not found.");
    await supabase.storage.from("documents").remove([doc.storage_path]);
    const { error } = await supabase.from("documents").delete().eq("id", id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
