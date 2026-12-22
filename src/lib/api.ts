import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient, getUser } from "@/auth/server";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function requireUser(): Promise<{ supabase: SupabaseClient; user: User }> {
  const user = await getUser();
  if (!user) throw new ApiError(401, "You must be logged in.");
  return { supabase: await createClient(), user };
}

/** Map any thrown error to a safe JSON response (never leaks internals/keys). */
export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message }, { status: e.status });
  const status = (e as { status?: number })?.status;
  if (status === 402) {
    return NextResponse.json({ error: "The free AI service allows about one request every 45 seconds. Please try again in a minute." }, { status: 503 });
  }
  if (status === 429) {
    return NextResponse.json({ error: "The AI provider is busy or over quota. Please try again shortly." }, { status: 503 });
  }
  if (status === 401) {
    return NextResponse.json({ error: "The AI provider rejected the request (check the LLM configuration)." }, { status: 502 });
  }
  console.error("API error:", e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
