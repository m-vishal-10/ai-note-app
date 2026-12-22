-- Hardening for usage limits. Additive and idempotent; run after 20261221000000_genai_rag.sql.
--
-- 1. usage_events.tokens had no lower bound. Because users may insert their own
--    usage rows (RLS "usage_insert_own"), anyone holding the public anon key and
--    their own JWT could insert a large NEGATIVE token row via PostgREST and wipe
--    out their daily AI budget. Tokens must now be within 0..1,000,000 per row.
--    NOT VALID keeps the migration safe on existing data while still enforcing
--    the rule for every new row.
-- 2. consume_rate_limit counted then inserted without a lock, so concurrent
--    requests could all see "under the limit" and pass together. It now takes a
--    per-user, per-kind transaction advisory lock and rejects nonsense arguments.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'usage_events_tokens_range' and conrelid = 'public.usage_events'::regclass
  ) then
    alter table public.usage_events
      add constraint usage_events_tokens_range check (tokens between 0 and 1000000) not valid;
  end if;
end $$;

create or replace function public.consume_rate_limit(
  p_kind text, p_max integer, p_window_seconds integer
) returns boolean
language plpgsql security invoker set search_path = public as $$
declare used integer;
begin
  if auth.uid() is null then return false; end if;
  if p_kind is null or length(p_kind) > 64
     or p_max is null or p_max < 1
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;

  -- Serialise concurrent calls for the same user + kind so the count is accurate.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || p_kind, 0));

  select count(*) into used from public.usage_events
   where user_id = auth.uid() and kind = p_kind
     and created_at > now() - make_interval(secs => p_window_seconds);
  if used >= p_max then return false; end if;
  insert into public.usage_events (user_id, kind) values (auth.uid(), p_kind);
  return true;
end $$;
