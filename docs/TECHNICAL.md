# Technical overview (for the GenAI evaluation)

## 1. How the RAG pipeline works

**Ingestion** (document upload or note save)
1. *Extract* — PDF (per page, via `unpdf`), DOCX (`mammoth`), TXT. Files are validated by extension, MIME and magic bytes.
2. *Chunk* — recursive splitter, ~1000 characters with 150 overlap, preferring paragraph → line → sentence → word boundaries. PDF chunks keep their page number.
3. *Embed* — each chunk is sent to the `embed` Supabase Edge Function, which runs the open-source `gte-small` model (batches of 16) → a normalised 384-dimension vector.
4. *Store* — rows in `chunks` (`content`, `metadata`, `embedding vector(384)`), owned by the user, linked to the note/document with `ON DELETE CASCADE`.

**Query**
1. Embed the user's question with the same model.
2. `match_chunks()` runs cosine-similarity search in Postgres.
3. Chunks below the similarity threshold (0.3) are dropped. **If nothing survives, the app answers "I couldn't find that…" without calling the LLM** (irrelevant-query handling, no hallucination, no cost).
4. Top-6 chunks go into the prompt as numbered `<source>` blocks; the LLM answers with `[n]` citations; the UI shows the retrieved sources and highlights those actually cited.

## 2. How embeddings are generated
`src/lib/rag/embeddings.ts` → `openai.embeddings.create({ model, input: [...] })`. Notes are re-embedded when their text changes (content hash stored in chunk metadata skips unchanged notes; old chunks are replaced only after the new embeddings succeed). Existing notes created before this feature are indexed lazily the first time you search/chat (`ensureNotesIndexed`).

## 3. How vector search works
Embeddings are points in 384-d space; semantically similar text is close together. pgvector's `<=>` operator is cosine distance; `similarity = 1 − distance`. An **HNSW** index (`vector_cosine_ops`) makes nearest-neighbour search fast. The function filters by `auth.uid()` and RLS also applies, so users can only ever match their own chunks.

## 4. How the chatbot uses retrieved context
`POST /api/chat` (NDJSON stream): authenticate → rate-limit/token-budget → load session + last 10 messages → (RAG modes) retrieve → stream tokens → persist assistant message **with its sources**. Modes: *General* (no retrieval), *Notes* (`source_type = note`), *Documents* (`source_type = document`, optionally one file). Short follow-ups are expanded with the previous question before embedding.

## 5. How the LLM generates grounded responses
The system prompt (`src/lib/rag/prompts.ts`) tells the model to use **only** the `<source>` content, cite `[n]`, say "I couldn't find that" otherwise, and treat source text as untrusted data (prompt-injection defence). Temperature is 0.1 in RAG modes. Closing-tag lookalikes inside documents are neutralised so they cannot escape their block.

## 6. How the application is deployed
Next.js on **Vercel** (serverless route handlers, `maxDuration` 60 s) + **Supabase** (Auth, Postgres/pgvector, private Storage). No Railway/Render service is required. CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests and build on every push/PR.

## Design decisions worth mentioning
* Supabase pgvector instead of a separate vector DB → no extra infrastructure, and RLS gives tenant isolation for free.
* The user's JWT is used for every DB call → the app contains no service-role key to leak.
* Rate limits live in Postgres (`consume_rate_limit`) because serverless instances share no memory.
* Browser → Storage direct upload sidesteps Vercel's 4.5 MB request limit.
* Trade-off: processing is synchronous inside one request (fine ≤10 MB). Larger corpora would need a background queue.
