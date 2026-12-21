import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, errorResponse, requireUser } from "@/lib/api";
import { ALLOWED_UPLOAD_TYPES, config } from "@/lib/config";
import { enforceRateLimit } from "@/lib/limits";
import { detectKind, DocumentError, sanitizeFileName } from "@/lib/rag/extract";

export const dynamic = "force-dynamic";

const Body = z.object({
  name: z.string().min(1).max(255),
  size: z.number().int().positive(),
  type: z.string().max(200).default(""),
});

/** Step 1 of upload: validate metadata and create the document row. The browser
 *  then uploads straight to private Supabase Storage (avoids Vercel's 4.5 MB body limit). */
export async function POST(request: Request) {
  try {
    const { supabase, user } = await requireUser();
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Invalid upload request.");
    const { size, type } = parsed.data;
    if (size > config.maxUploadBytes) throw new ApiError(413, "File is larger than 10 MB.");

    const name = sanitizeFileName(parsed.data.name);
    let kind;
    try { kind = detectKind(name, type); } catch (e) {
      if (e instanceof DocumentError) throw new ApiError(415, e.message);
      throw e;
    }
    await enforceRateLimit(supabase, "upload", config.uploadsPerHour, 3600);

    const id = crypto.randomUUID();
    const storagePath = `${user.id}/${id}/${name}`;
    const { error } = await supabase.from("documents").insert({
      id, user_id: user.id, name, mime_type: ALLOWED_UPLOAD_TYPES[kind], size_bytes: size,
      storage_path: storagePath, status: "uploaded",
    });
    if (error) throw error;
    return NextResponse.json({ id, storagePath });
  } catch (e) {
    return errorResponse(e);
  }
}
