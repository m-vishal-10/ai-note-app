import { NextResponse } from "next/server";
import { errorResponse, requireUser } from "@/lib/api";

export const dynamic = "force-dynamic";

// Uses the authenticated user (previously trusted a `userId` query parameter).
export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    const { data } = await supabase
      .from("notes").select("id").eq("author_id", user.id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    return NextResponse.json({ newestNoteId: data?.id ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
