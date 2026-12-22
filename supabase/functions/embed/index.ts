// Supabase Edge Function: text embeddings with the built-in open-source
// gte-small model (384 dimensions). No external API or key is involved.
//
// POST { input: string[] }  ->  { embeddings: number[][] }
// Requires a signed-in user's access token (Authorization: Bearer <jwt>);
// the public anon/publishable key alone is rejected.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MAX_ITEMS = 32;
const MAX_CHARS = 2000;

// One inference session per worker, reused across requests.
const session = new Supabase.ai.Session("gte-small");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function publicKey(): string {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    return (Object.values(keys)[0] as string) ?? "";
  } catch {
    return "";
  }
}

// GET = health check: embeds a fixed phrase once per worker (no user input, cached).
let health: Promise<{ ok: boolean; model: string; dimensions: number }> | null = null;

Deno.serve(async (req) => {
  if (req.method === "GET") {
    health ??= session.run("health check", { mean_pool: true, normalize: true })
      .then((v) => ({ ok: true, model: "gte-small", dimensions: (v as ArrayLike<number>).length }));
    return json(await health);
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Missing access token" }, 401);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, publicKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return json({ error: "Invalid or expired session" }, 401);

  let input: unknown;
  try {
    ({ input } = await req.json());
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ITEMS ||
      !input.every((t) => typeof t === "string")) {
    return json({ error: `input must be an array of 1-${MAX_ITEMS} strings` }, 400);
  }

  const embeddings: number[][] = [];
  for (const text of input as string[]) {
    const vector = await session.run(text.slice(0, MAX_CHARS) || " ", { mean_pool: true, normalize: true });
    embeddings.push(Array.from(vector as ArrayLike<number>));
  }
  return json({ embeddings });
});
