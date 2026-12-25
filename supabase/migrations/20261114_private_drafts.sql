-- Kobunlog: private per-user drafts. No public posting is enabled here.
begin;

create table public.kobunlog_drafts (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title text not null default '' check (char_length(title) <= 160),
  body text not null default '' check (char_length(body) <= 20000),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
create index kobunlog_drafts_owner_updated on public.kobunlog_drafts(owner_id, updated_at desc);

alter table public.kobunlog_drafts enable row level security;
revoke all on public.kobunlog_drafts from anon, authenticated;
grant select, insert, update on public.kobunlog_drafts to authenticated;

create policy kobunlog_drafts_select on public.kobunlog_drafts
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy kobunlog_drafts_insert on public.kobunlog_drafts
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy kobunlog_drafts_update on public.kobunlog_drafts
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create function public.kobunlog_save_draft(
  p_id uuid, p_title text, p_body text, p_expected_revision bigint
) returns setof public.kobunlog_drafts
language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_expected_revision = 0 then
    return query insert into public.kobunlog_drafts(id, owner_id, title, body)
      values (p_id, auth.uid(), p_title, p_body) returning *;
  elsif p_expected_revision > 0 then
    return query update public.kobunlog_drafts
      set title = p_title, body = p_body, revision = revision + 1, updated_at = now()
      where id = p_id and owner_id = auth.uid() and revision = p_expected_revision
      returning *;
    if not found then
      raise exception 'Draft revision conflict' using errcode = '40001';
    end if;
  else
    raise exception 'Invalid revision' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.kobunlog_save_draft(uuid, text, text, bigint) from public, anon;
grant execute on function public.kobunlog_save_draft(uuid, text, text, bigint) to authenticated;
commit;
