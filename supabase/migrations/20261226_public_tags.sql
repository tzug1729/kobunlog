begin;
alter table public.kobunlog_drafts add column tags text[] not null default '{}';
alter table public.kobunlog_posts add column tags text[] not null default '{}';
grant select(tags) on public.kobunlog_posts to anon, authenticated;
create index kobunlog_post_tags on public.kobunlog_posts using gin(tags);

-- Preserve the existing ownership, deletion and optimistic locking checks.
create function public.kobunlog_save_tagged_draft(
  p_id uuid,p_title text,p_body text,p_expected_revision bigint,p_tags text[]
) returns setof public.kobunlog_drafts
language plpgsql security definer set search_path = '' as $$
begin
  if cardinality(p_tags)>8 or array_ndims(p_tags)>1 or exists(
    select 1 from unnest(p_tags) t where t is null or char_length(t) not between 1 and 20
    or t ~ '[[:cntrl:][:space:]　、,#＃]' ) then raise exception 'invalid tag'; end if;
  perform public.kobunlog_save_draft(p_id,p_title,p_body,p_expected_revision);
  return query update public.kobunlog_drafts set tags=p_tags
    where id=p_id and owner_id=auth.uid() returning *;
end $$;
revoke all on function public.kobunlog_save_tagged_draft(uuid,text,text,bigint,text[]) from public, anon;
grant execute on function public.kobunlog_save_tagged_draft(uuid,text,text,bigint,text[]) to authenticated;

-- Only copy tags when the locked draft is actually published.
create function public.kobunlog_snapshot_tags() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select tags into strict new.tags from public.kobunlog_drafts
    where id=new.source_draft and owner_id=new.owner_id;
  if tg_op='UPDATE' and old.tags is distinct from new.tags then new.updated_at=clock_timestamp(); end if;
  return new;
end $$;
revoke all on function public.kobunlog_snapshot_tags() from public, anon, authenticated;
create trigger snapshot_tags before insert or update of body,title on public.kobunlog_posts
  for each row execute function public.kobunlog_snapshot_tags();
commit;
