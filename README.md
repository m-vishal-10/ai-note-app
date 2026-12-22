# AI Notes — GenAI edition

A Next.js + Supabase notes app extended with **LLM integration, a real RAG pipeline (pgvector), document upload, semantic search and a streaming AI chatbot**.

## Features

| Area | What it does |
|---|---|
| **Notes** | Create / edit / delete notes (autosave). AI tools: generate a note from a prompt, summarize, improve/rewrite, key takeaways. |
| **AI Chat** (`/chat`) | ChatGPT-style streaming chat with multiple saved sessions, Markdown, loading + error states. Modes: **General AI**, **Chat with Notes**, **Chat with Documents**. RAG answers show "Based on N retrieved excerpts" and expandable, cited sources. |
| **Documents** (`/documents`) | Drag-and-drop PDF/DOCX/TXT (≤ 10 MB), upload progress, processing status, key takeaways, delete (removes file **and** embeddings). |
| **AI Search** (`/search`) | Semantic search over notes + documents by meaning, with similarity scores. |
| **Dashboard** (`/dashboard`) | Counts, recent notes/documents, quick actions. |

## Architecture

Everything runs on **Next.js (App Router) + Supabase**; no separate backend is needed.

```
Browser ──► Next.js route handlers / server actions (Vercel) ──► LLM: Vercel AI Gateway (gpt-oss-120b, OIDC auth)
   │                         │                                     └─ fallback: Pollinations (free, keyless)
   │                         ├──► Supabase Edge Function `embed` (gte-small, free, open source)
   │                         │
   │ (direct, RLS-protected) └──► Supabase Postgres (+pgvector) + Storage + Auth
   └─ file upload ───────────────► Supabase Storage (private bucket)
```

* **Why no Express/FastAPI/Railway/Render?** Chat streaming, embeddings, retrieval and document parsing all fit in Vercel serverless functions (`maxDuration = 60`). Documents are capped at 10 MB / 400 chunks so processing completes in one invocation. If you later need larger files, move `/api/documents/[id]/process` to a queue/worker.
* The browser uploads files **directly to Supabase Storage** (Vercel limits request bodies to 4.5 MB), then calls `/api/documents/[id]/process`.
* All data access uses the **user's own Supabase session** (anon key + RLS). **No service-role key exists in the app.**
* **No AI API key is needed.** On Vercel the chat model is reached through Vercel AI Gateway using the deployment's own OIDC token (billed to the team's free monthly gateway credits; Vercel requires a card on file before those credits can be used). `vercel.json` pins functions to `bom1` (Mumbai), next to the Supabase project. If the gateway is unavailable the app falls back to Pollinations' free anonymous endpoint (about one request per 45 s per IP, prompts trimmed to ~15k characters). Set `LLM_API_KEY` (+ `LLM_BASE_URL`) to use any other OpenAI-compatible provider. All LLM access is in `src/lib/llm.ts` (server-only).
* Embeddings use Supabase's built-in open-source `gte-small` model (384-d) in the `embed` Edge Function (`supabase/functions/embed`), called with the signed-in user's token.

### Key files

```
src/lib/rag/chunking.ts    recursive text splitter (1000 chars, 150 overlap)
src/lib/rag/extract.ts     PDF (unpdf) / DOCX (mammoth) / TXT extraction + validation
src/lib/llm.ts             OpenAI-compatible chat client + provider fallback chain
src/lib/rag/embeddings.ts  calls the `embed` Edge Function (gte-small, 384-d), batched
src/lib/rag/service.ts     indexNote, indexDocument, ensureNotesIndexed, retrieve
src/lib/rag/prompts.ts     grounded + injection-resistant prompts, citation parsing
src/app/api/chat           streaming chat (NDJSON) for all three modes
src/app/api/documents      upload registration, processing, deletion
src/app/api/search         semantic search
src/app/api/ai/transform   generate / summarize / improve / takeaways
supabase/migrations        schema, pgvector, RLS, storage policies, rate limits
supabase/functions/embed   Edge Function: gte-small embeddings
supabase/tests             SQL tests for RLS isolation + vector search
```

## Tech stack
Next.js 15 · React 19 · TypeScript · Tailwind 4 / shadcn-ui · Supabase (Auth, Postgres, pgvector, Storage) · Vercel AI Gateway (`openai/gpt-oss-120b`, open weights) with Pollinations fallback · Supabase Edge Functions (`gte-small` embeddings) · react-markdown · unpdf · mammoth · zod · vitest.

## Setup

1. `npm install`
2. Create a Supabase project. In **SQL Editor** run the files in `supabase/migrations/` in filename order: `20261220000000_base_schema.sql` (users + notes tables), `20261221000000_genai_rag.sql` (enables pgvector, creates tables, RLS, the private `documents` bucket and its policies), then `20261222000000_harden_usage_limits.sql` (blocks negative token rows that would reset the daily budget, and makes rate limiting race-free). All are additive/idempotent and do not touch existing note rows. Then deploy the embedding function: `supabase functions deploy embed --no-verify-jwt` (it verifies the user token itself).
3. `cp .env.example .env.local` and fill in the values below.
4. `npm run dev` → http://localhost:3000

### Environment variables

| Name | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Public anon key (safe; RLS protects data) |
| `LLM_CHAT_MODEL` | no | default `openai/gpt-oss-120b` (AI Gateway model id) |
| `LLM_API_KEY`, `LLM_BASE_URL` | no | **Server only.** Use your own OpenAI-compatible provider instead of AI Gateway |
| `AI_GATEWAY_API_KEY` | no | Only needed to use AI Gateway outside Vercel |
| `LLM_FALLBACK` | no | `off` disables the Pollinations fallback |
| `DAILY_TOKEN_LIMIT` | no | per-user/day, default 300000 |
| `RATE_LIMIT_CHAT_PER_MIN`, `RATE_LIMIT_AI_PER_MIN`, `RATE_LIMIT_UPLOADS_PER_HOUR`, `RATE_LIMIT_SEARCH_PER_MIN` | no | defaults 15 / 20 / 20 / 30 |

### Scripts
`npm run dev | build | lint | typecheck | test`

## Database schema

* `notes` (existing) — `id, text, author_id, created_at, updated_at`; RLS owner policies + `updated_at` trigger added.
* `documents` — file metadata, `status` (`uploaded|processing|ready|failed`), `chunk_count`, `storage_path`.
* `chunks` — `source_type` (`note|document`), `note_id` / `document_id` (**ON DELETE CASCADE**), `content`, `metadata` (title, page, note hash), `embedding vector(384)` with an HNSW cosine index.
* `chat_sessions`, `chat_messages` (with `sources jsonb` so citations persist).
* `usage_events` — rate-limit + token accounting.
* Functions: `match_chunks(...)` (cosine search, `SECURITY INVOKER`), `consume_rate_limit(...)`, `tokens_used_today()`.
* Storage bucket `documents` (private); object path `<user_id>/<document_id>/<file>`; policies require the first folder to equal `auth.uid()`.

## Security

* Auth enforced in middleware (real Supabase session check) and in every API route.
* **RLS on every table**; `chunks` inserts must reference the caller's own note/document. Verified by `supabase/tests/rls_and_rag.test.sql`.
* File validation: extension + MIME + magic bytes, 10 MB cap, sanitized names, text length cap, chunk cap.
* **Prompt-injection defence**: retrieved text is wrapped in `<source>` tags, closing-tag lookalikes are neutralised, the system prompt declares sources untrusted data, and output is rendered through react-markdown (no raw HTML — the old `dangerouslySetInnerHTML` was removed).
* Per-user rate limits (chat, AI, search, uploads) and a daily token budget; provider errors are mapped to safe messages.
* Secrets: none committed; `.env*` is git-ignored except `.env.example`.

## Deployment (Vercel + Supabase)

1. Apply both migrations (in filename order) to the Supabase project.
2. In Vercel → Project → Settings → Environment Variables set the three required variables (Production + Preview).
3. Push the branch → Vercel builds a **Preview**; verify sign-up, note AI tools, upload a document, ask a question in *Chat with Documents*.
4. Merge to `main` for Production.

> The repository still contains an Azure App Service workflow (`main_AINotesApp.yml`) that deploys on every push to `main`; disable it if Vercel is your only target.

More detail for presenting the project: [`docs/TECHNICAL.md`](docs/TECHNICAL.md).
