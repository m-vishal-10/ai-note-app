-- Run against a scratch DB that has all migrations in supabase/migrations applied:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_rag.test.sql
-- Each check prints PASS/FAIL. Uses unit vectors so similarity is exact.
\set QUIET on
create or replace function pg_temp.vec(k int) returns extensions.vector language sql immutable as $$
  select ('[' || string_agg(case when i = k then '1' else '0' end, ',') || ']')::extensions.vector
  from generate_series(1,384) i $$;
create or replace function pg_temp.check(name text, ok boolean) returns void language plpgsql as $$
begin raise notice '% : %', case when ok then 'PASS' else 'FAIL' end, name;
  if not ok then raise exception 'test failed: %', name; end if; end $$;

-- fixtures (as superuser)
insert into auth.users (id, email) values
 ('aaaaaaaa-0000-0000-0000-000000000001','alice@x'), ('bbbbbbbb-0000-0000-0000-000000000002','bob@x');
insert into public.notes (id, author_id, text) values
 ('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001','alice note about budgets');
insert into public.documents (id, user_id, name, mime_type, size_bytes, storage_path, status) values
 ('22222222-2222-2222-2222-222222222222','aaaaaaaa-0000-0000-0000-000000000001','a.pdf','application/pdf',10,'aaaaaaaa-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222/a.pdf','ready');
insert into storage.objects (bucket_id, name) values ('documents','aaaaaaaa-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222/a.pdf');

set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);

-- Alice indexes: note chunk (dim 1), doc chunks (dim 2 = on-topic, dim 3 = other page)
insert into public.chunks (user_id, source_type, note_id, chunk_index, content, metadata, embedding) values
 (auth.uid(),'note','11111111-1111-1111-1111-111111111111',0,'budget text','{"title":"Budgets"}', pg_temp.vec(1));
insert into public.chunks (user_id, source_type, document_id, chunk_index, content, metadata, embedding) values
 (auth.uid(),'document','22222222-2222-2222-2222-222222222222',0,'refund policy 14 days','{"title":"a.pdf","page":1}', pg_temp.vec(2)),
 (auth.uid(),'document','22222222-2222-2222-2222-222222222222',1,'shipping info','{"title":"a.pdf","page":2}', pg_temp.vec(3));

select pg_temp.check('alice sees own 3 chunks', (select count(*) from public.chunks) = 3);
select pg_temp.check('match_chunks ranks exact match first with similarity 1',
  (select similarity from public.match_chunks(pg_temp.vec(2)) order by similarity desc limit 1) = 1);
select pg_temp.check('orthogonal chunks are excluded by min_similarity (irrelevant query -> only the exact hit)',
  (select count(*) from public.match_chunks(pg_temp.vec(2), 6, 0.3)) = 1);
select pg_temp.check('irrelevant query (unrelated direction) returns nothing',
  (select count(*) from public.match_chunks(pg_temp.vec(300), 6, 0.3)) = 0);
select pg_temp.check('source type filter works',
  (select count(*) from public.match_chunks(pg_temp.vec(1), 6, 0.0, array['document'])) = 2);
select pg_temp.check('document id filter works',
  (select count(*) from public.match_chunks(pg_temp.vec(2), 6, 0.0, array['document'], array['99999999-9999-9999-9999-999999999999']::uuid[])) = 0);

-- rate limiting
select pg_temp.check('rate limit allows up to max', public.consume_rate_limit('t', 2, 60) and public.consume_rate_limit('t', 2, 60));
select pg_temp.check('rate limit blocks over max', not public.consume_rate_limit('t', 2, 60));
insert into public.usage_events (user_id, kind, tokens) values (auth.uid(), 'tokens:chat', 1234);
select pg_temp.check('tokens_used_today sums', public.tokens_used_today() = 1234);
do $$ begin
  begin insert into public.usage_events (user_id, kind, tokens) values (auth.uid(), 'tokens:chat', -1000000);
    raise exception 'FAIL user reset own token budget with a negative row';
  exception when check_violation then raise notice 'PASS : negative token rows are rejected (budget cannot be reset)'; end;
  begin perform public.consume_rate_limit('t', 0, 60);
    raise exception 'FAIL consume_rate_limit accepted p_max = 0';
  exception when invalid_parameter_value then raise notice 'PASS : consume_rate_limit rejects invalid arguments'; end;
end $$;
select pg_temp.check('budget unchanged after rejected inserts', public.tokens_used_today() = 1234);

-- chat
insert into public.chat_sessions (id, user_id, title) values ('33333333-3333-3333-3333-333333333333', auth.uid(), 't');
insert into public.chat_messages (session_id, user_id, role, content) values ('33333333-3333-3333-3333-333333333333', auth.uid(), 'user', 'hi');

select pg_temp.check('alice can read own storage object', (select count(*) from storage.objects) = 1);

-- ===================== Bob (attacker) =====================
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select pg_temp.check('bob sees no notes', (select count(*) from public.notes) = 0);
select pg_temp.check('bob sees no documents', (select count(*) from public.documents) = 0);
select pg_temp.check('bob sees no chunks', (select count(*) from public.chunks) = 0);
select pg_temp.check('bob sees no chats', (select count(*) from public.chat_sessions) + (select count(*) from public.chat_messages) = 0);
select pg_temp.check('bob CANNOT retrieve alice chunks via match_chunks using alice''s exact vector',
  (select count(*) from public.match_chunks(pg_temp.vec(2), 20, 0.0)) = 0);
select pg_temp.check('bob cannot see alice storage object', (select count(*) from storage.objects) = 0);
do $$ declare n int; m int; begin
  update public.notes set text='pwn' where id='11111111-1111-1111-1111-111111111111'; get diagnostics n = row_count;
  delete from public.notes where id='11111111-1111-1111-1111-111111111111'; get diagnostics m = row_count;
  if n + m <> 0 then raise exception 'FAIL bob modified alice note'; end if;
  raise notice 'PASS : bob cannot update/delete alice note';
end $$;

do $$ begin
  begin insert into public.chunks (user_id, source_type, document_id, chunk_index, content, embedding)
    values (auth.uid(),'document','22222222-2222-2222-2222-222222222222',9,'poison', pg_temp.vec(2));
    raise exception 'FAIL bob poisoned alice document';
  exception when insufficient_privilege then raise notice 'PASS : bob cannot insert chunks into alice''s document'; end;
  begin insert into public.chunks (user_id, source_type, note_id, chunk_index, content, embedding)
    values ('aaaaaaaa-0000-0000-0000-000000000001','note','11111111-1111-1111-1111-111111111111',9,'spoof', pg_temp.vec(2));
    raise exception 'FAIL bob spoofed user_id';
  exception when insufficient_privilege then raise notice 'PASS : bob cannot spoof user_id on chunks'; end;
  begin insert into public.chat_messages (session_id, user_id, role, content)
    values ('33333333-3333-3333-3333-333333333333', auth.uid(), 'user', 'injected');
    raise exception 'FAIL bob wrote into alice chat';
  exception when insufficient_privilege then raise notice 'PASS : bob cannot write into alice''s chat session'; end;
end $$;

-- ===================== Alice again: cascades =====================
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select pg_temp.check('alice note intact after bob''s attempts', (select text from public.notes) = 'alice note about budgets');
delete from public.documents where id = '22222222-2222-2222-2222-222222222222';
select pg_temp.check('deleting a document cascades to its embeddings', (select count(*) from public.chunks where source_type='document') = 0);
delete from public.notes where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check('deleting a note cascades to its embeddings', (select count(*) from public.chunks) = 0);
delete from public.chat_sessions where id = '33333333-3333-3333-3333-333333333333';
select pg_temp.check('deleting a chat cascades to its messages', (select count(*) from public.chat_messages) = 0);
