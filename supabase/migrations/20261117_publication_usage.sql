-- Apply after 20261114_private_drafts.sql and 20261115_profiles.sql.
-- Public posts contain snapshots. Draft edits never change published text.
begin;
create table if not exists public.kobunlog_usage (
  scope text not null, period text not null, used integer not null check (used >= 0),
  primary key (scope, period)
);
create table if not exists public.kobunlog_assessments (
  owner_id uuid not null references auth.users(id) on delete cascade,
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  title text not null, body text not null, result jsonb not null,
  created_at timestamptz not null default now(), primary key (owner_id, content_hash)
);
create table if not exists public.kobunlog_posts (
  id uuid primary key default gen_random_uuid(),
  source_draft uuid not null unique references public.kobunlog_drafts(id),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 20000),
  author_name text not null, author_handle text not null,
  published_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.kobunlog_usage enable row level security;
alter table public.kobunlog_assessments enable row level security;
alter table public.kobunlog_posts enable row level security;
revoke all on public.kobunlog_usage, public.kobunlog_assessments, public.kobunlog_posts from public, anon, authenticated;
grant all on public.kobunlog_usage, public.kobunlog_assessments, public.kobunlog_posts to service_role;
grant select (id,title,body,author_name,author_handle,published_at,updated_at) on public.kobunlog_posts to anon, authenticated;
drop policy if exists kobunlog_read_published on public.kobunlog_posts;
create policy kobunlog_read_published on public.kobunlog_posts for select to anon, authenticated using (true);

-- One transaction and one shared lock: concurrent workers/restarts cannot reset
-- or race the counters. Limits cannot be supplied by a browser.
create or replace function public.kobunlog_reserve_usage(p_owner uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  jst timestamp := clock_timestamp() at time zone 'Asia/Tokyo';
  daily text; monthly text; person_scope text; person_used integer; site_used integer; cap integer;
begin
  if p_kind not in ('jev','translation') or p_owner is null then raise exception 'invalid kind'; end if;
  if not exists(select 1 from auth.users where id = p_owner) then raise exception 'unknown owner'; end if;
  daily := to_char(jst,'YYYY-MM-DD'); monthly := to_char(jst,'YYYY-MM');
  person_scope := p_kind || ':' || p_owner::text; cap := case when p_kind = 'jev' then 5 else 3 end;
  perform pg_advisory_xact_lock(20261117,1);
  select used into person_used from public.kobunlog_usage where scope = person_scope and period = daily;
  select used into site_used from public.kobunlog_usage where scope = 'jev:site' and period = monthly;
  person_used := coalesce(person_used,0); site_used := coalesce(site_used,0);
  if person_used >= cap then return jsonb_build_object('allowed',false,'error','daily-limit'); end if;
  if p_kind = 'jev' and site_used >= 150 then return jsonb_build_object('allowed',false,'error','monthly-limit'); end if;
  insert into public.kobunlog_usage(scope,period,used) values(person_scope,daily,1)
    on conflict(scope,period) do update set used = public.kobunlog_usage.used + 1;
  if p_kind = 'jev' then
    insert into public.kobunlog_usage(scope,period,used) values('jev:site',monthly,1)
      on conflict(scope,period) do update set used = public.kobunlog_usage.used + 1;
  end if;
  return jsonb_build_object('allowed',true,'remaining',cap-person_used-1);
end $$;

create or replace function public.kobunlog_cache_assessment(p_owner uuid,p_hash text,p_title text,p_body text,p_result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_result->>'revision' is distinct from p_hash or p_result#>>'{overall,choice}' not in ('classical','other','uncertain')
    or p_result#>>'{overall,choice}' is null then raise exception 'invalid result'; end if;
  insert into public.kobunlog_assessments(owner_id,content_hash,title,body,result)
  values(p_owner,p_hash,p_title,p_body,p_result) on conflict(owner_id,content_hash) do nothing;
end $$;

-- Only the server service role can call this. Lock the current draft and compare
-- the actual text with the server-owned cached decision before publishing.
create or replace function public.kobunlog_publish(p_owner uuid,p_draft uuid,p_revision bigint,p_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  draft public.kobunlog_drafts%rowtype;
  checked public.kobunlog_assessments%rowtype;
  profile public.kobunlog_profiles%rowtype;
  posted public.kobunlog_posts%rowtype;
begin
  select * into draft from public.kobunlog_drafts where id = p_draft and owner_id = p_owner for update;
  if not found or draft.revision <> p_revision then raise exception 'revision conflict' using errcode = '40001'; end if;
  select * into checked from public.kobunlog_assessments where owner_id = p_owner and content_hash = p_hash;
  if not found or checked.title is distinct from draft.title or checked.body is distinct from draft.body
    or checked.result#>>'{overall,choice}' is distinct from 'classical' then raise exception 'not assessed'; end if;
  if btrim(draft.title) = '' then raise exception 'empty title'; end if;
  select * into profile from public.kobunlog_profiles where id = p_owner;
  if not found then raise exception 'profile required'; end if;
  insert into public.kobunlog_posts(source_draft,owner_id,title,body,author_name,author_handle)
    values(draft.id,p_owner,draft.title,draft.body,profile.display_name,profile.handle)
    on conflict(source_draft) do update set
      title = excluded.title, body = excluded.body,
      author_name = excluded.author_name, author_handle = excluded.author_handle,
      updated_at = case when (public.kobunlog_posts.title,public.kobunlog_posts.body) is distinct from (excluded.title,excluded.body)
        then clock_timestamp() else public.kobunlog_posts.updated_at end
    returning * into posted;
  return jsonb_build_object('id',posted.id,'title',posted.title,'body',posted.body,
    'author_name',posted.author_name,'author_handle',posted.author_handle,
    'published_at',posted.published_at,'updated_at',posted.updated_at);
end $$;
revoke all on function public.kobunlog_reserve_usage(uuid,text) from public, anon, authenticated;
revoke all on function public.kobunlog_cache_assessment(uuid,text,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.kobunlog_publish(uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.kobunlog_reserve_usage(uuid,text) to service_role;
grant execute on function public.kobunlog_cache_assessment(uuid,text,text,text,jsonb) to service_role;
grant execute on function public.kobunlog_publish(uuid,uuid,bigint,text) to service_role;
commit;
