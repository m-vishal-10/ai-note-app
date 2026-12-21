import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api";
import { config } from "@/lib/config";

/** Throws 429 if the user exceeded `max` calls of `kind` in the window. */
export async function enforceRateLimit(
  supabase: SupabaseClient,
  kind: string,
  max: number,
  windowSeconds: number,
) {
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    p_kind: kind,
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) throw error;
  if (!data) throw new ApiError(429, "Too many requests. Please slow down and try again in a moment.");
}

export async function enforceTokenBudget(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc("tokens_used_today");
  if (error) throw error;
  if (Number(data) >= config.dailyTokenLimit) {
    throw new ApiError(429, "Daily AI usage limit reached. It resets at midnight UTC.");
  }
}

export async function recordTokens(
  supabase: SupabaseClient,
  userId: string,
  kind: string,
  tokens: number,
) {
  if (!tokens) return;
  await supabase.from("usage_events").insert({ user_id: userId, kind: `tokens:${kind}`, tokens });
}
