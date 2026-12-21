-- GenAI enhancement: pgvector RAG, documents, chat history, usage limits, RLS.
-- Additive and idempotent. Does NOT modify or delete existing note rows.
-- Run in the Supabase SQL editor (or `supabase db push`) BEFORE deploying the app.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- notes: make sure RLS + owner policies exist (the app already filters by
-- author_id, this makes the database enforce it) and updated_at is maintained.
-- ---------------------------------------------------------------------------
alter table public.notes enable row level security;

drop policy if exists "notes_select_own" on public.notes;
drop policy if exists "notes_insert_own" on public.notes;
drop policy if exists "notes_update_own" on public.notes;
drop policy if exists "notes_delete_own" on public.notes;
create policy "notes_select_own" on public.notes for select using (author_id = auth.uid());
create policy "notes_insert_own" on public.notes for insert with check (author_id = auth.uid());
create policy "notes_update_own" on public.notes for update using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "notes_delete_own" on public.notes for delete using (author_id = auth.uid());

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists notes_set_updated_at on public.notes;
create trigger notes_set_updated_at before update on public.notes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- documents (metadata for files stored in the private `documents` bucket)
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  name          text not null,
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0),
  storage_path  text not null,
  status        text not null default 'uploaded'
                check (status in ('uploaded','processing','ready','failed')),
  error         text,
  chunk_count   integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists documents_user_idx on public.documents (user_id, created_at desc);
drop trigger if exists documents_set_updated_at on public.documents;
create trigger documents_set_updated_at before update on public.documents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- chunks: one row per embedded text chunk, for both notes and documents.
-- ON DELETE CASCADE removes embeddings when a note/document is deleted.
-- ---------------------------------------------------------------------------
create table if not exists public.chunks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  source_type  text not null check (source_type in ('note','document')),
  note_id      uuid references public.notes(id) on delete cascade,
  document_id  uuid references public.documents(id) on delete cascade,
  chunk_index  integer not null,
  content      text not null,
  metadata     jsonb not null default '{}'::jsonb,
  embedding    extensions.vector(1536) not null,
  created_at   timestamptz not null default now(),
  check (
    (source_type = 'note'     and note_id is not null     and document_id is null) or
    (source_type = 'document' and document_id is not null and note_id is null)
  )
);
create index if not exists chunks_user_idx on public.chunks (user_id, source_type);
create index if not exists chunks_note_idx on public.chunks (note_id);
create index if not exists chunks_document_idx on public.chunks (document_id);
create index if not exists chunks_embedding_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- chat history
-- ---------------------------------------------------------------------------
create table if not exists public.chat_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null default 'New chat',
  mode        text not null default 'general' check (mode in ('general','notes','documents')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists chat_sessions_user_idx on public.chat_sessions (user_id, updated_at desc);

create table if not exists public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.chat_sessions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null check (role in ('user','assistant')),
  content     text not null,
  sources     jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_session_idx on public.chat_messages (session_id, created_at);

-- ---------------------------------------------------------------------------
-- usage events (rate limiting + daily token budget)
-- ---------------------------------------------------------------------------
create table if not exists public.usage_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null,
  tokens      integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists usage_events_user_kind_idx on public.usage_events (user_id, kind, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security: every table is owner-only.
-- ---------------------------------------------------------------------------
alter table public.documents     enable row level security;
alter table public.chunks        enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.usage_events  enable row level security;

drop policy if exists "documents_owner" on public.documents;
create policy "documents_owner" on public.documents
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- chunks: a user may only insert chunks that point at their OWN note/document.
drop policy if exists "chunks_select_own" on public.chunks;
drop policy if exists "chunks_insert_own" on public.chunks;
drop policy if exists "chunks_delete_own" on public.chunks;
create policy "chunks_select_own" on public.chunks for select using (user_id = auth.uid());
create policy "chunks_delete_own" on public.chunks for delete using (user_id = auth.uid());
create policy "chunks_insert_own" on public.chunks for insert with check (
  user_id = auth.uid()
  and (
    (note_id is not null and exists (
      select 1 from public.notes n where n.id = note_id and n.author_id = auth.uid()))
    or
    (document_id is not null and exists (
      select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid()))
  )
);

drop policy if exists "chat_sessions_owner" on public.chat_sessions;
create policy "chat_sessions_owner" on public.chat_sessions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "chat_messages_owner" on public.chat_messages;
create policy "chat_messages_owner" on public.chat_messages
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = auth.uid())
  );

drop policy if exists "usage_select_own" on public.usage_events;
drop policy if exists "usage_insert_own" on public.usage_events;
create policy "usage_select_own" on public.usage_events for select using (user_id = auth.uid());
create policy "usage_insert_own" on public.usage_events for insert with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Semantic search. SECURITY INVOKER => RLS applies; the explicit user filter is
-- defence in depth. similarity = 1 - cosine distance.
-- ---------------------------------------------------------------------------
create or replace function public.match_chunks(
  query_embedding extensions.vector(1536),
  match_count     integer default 6,
  min_similarity  double precision default 0.25,
  source_types    text[] default array['note','document'],
  document_ids    uuid[] default null
)
returns table (
  id uuid, source_type text, note_id uuid, document_id uuid,
  chunk_index integer, content text, metadata jsonb, similarity double precision
)
language sql stable security invoker
set search_path = public, extensions
as $$
  select c.id, c.source_type, c.note_id, c.document_id, c.chunk_index, c.content, c.metadata,
         1 - (c.embedding <=> query_embedding) as similarity
  from public.chunks c
  where c.user_id = auth.uid()
    and c.source_type = any(source_types)
    and (document_ids is null or c.document_id = any(document_ids))
    and 1 - (c.embedding <=> query_embedding) >= min_similarity
  order by c.embedding <=> query_embedding
  limit least(match_count, 20);
$$;

-- ---------------------------------------------------------------------------
-- Rate limiting + token budget. Records one event if the caller is under the
-- limit. Returns true when allowed.
-- ---------------------------------------------------------------------------
create or replace function public.consume_rate_limit(
  p_kind text, p_max integer, p_window_seconds integer
) returns boolean
language plpgsql security invoker set search_path = public as $$
declare used integer;
begin
  if auth.uid() is null then return false; end if;
  select count(*) into used from public.usage_events
   where user_id = auth.uid() and kind = p_kind
     and created_at > now() - make_interval(secs => p_window_seconds);
  if used >= p_max then return false; end if;
  insert into public.usage_events (user_id, kind) values (auth.uid(), p_kind);
  return true;
end $$;

create or replace function public.tokens_used_today() returns bigint
language sql stable security invoker set search_path = public as $$
  select coalesce(sum(tokens), 0) from public.usage_events
   where user_id = auth.uid() and created_at > date_trunc('day', now());
$$;

-- ---------------------------------------------------------------------------
-- Private storage bucket: files live under "<user_id>/<document_id>/<name>".
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain'
])
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "documents_storage_select" on storage.objects;
drop policy if exists "documents_storage_insert" on storage.objects;
drop policy if exists "documents_storage_delete" on storage.objects;
create policy "documents_storage_select" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents_storage_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents_storage_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
