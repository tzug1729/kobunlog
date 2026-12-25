-- Apply after 20261118_reading_metadata.sql.
begin;
create table public.kobunlog_deleted_drafts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  draft_id uuid not null,
  post_id uuid unique,
  primary key (owner_id, draft_id)
);
alter table public.kobunlog_deleted_drafts enable row level security;
revoke all on public.kobunlog_deleted_drafts from public, anon, authenticated;
revoke insert, update, delete on public.kobunlog_drafts from public, anon, authenticated;

create or replace function public.kobunlog_save_draft(
  p_id uuid, p_title text, p_body text, p_expected_revision bigint
) returns setof public.kobunlog_drafts
language plpgsql security definer set search_path = '' as $$
declare owner uuid := auth.uid();
begin
  if owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 0));
  if exists (select 1 from public.kobunlog_deleted_drafts where owner_id = owner and draft_id = p_id) then
    raise exception 'Draft deleted' using errcode = 'P0410';
  end if;
  if p_expected_revision = 0 then
    return query insert into public.kobunlog_drafts(id, owner_id, title, body)
      values (p_id, owner, p_title, p_body) returning *;
  elsif p_expected_revision > 0 then
    return query update public.kobunlog_drafts
      set title = p_title, body = p_body, revision = revision + 1,
        updated_at = case when (title, body) is distinct from (p_title, p_body) then now() else updated_at end
      where id = p_id and owner_id = owner and revision = p_expected_revision returning *;
    if not found then raise exception 'Draft revision conflict' using errcode = '40001'; end if;
  else
    raise exception 'Invalid revision' using errcode = '22023';
  end if;
end $$;

create function public.kobunlog_draft_scope(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when exists (select 1 from public.kobunlog_deleted_drafts where owner_id = auth.uid() and draft_id = p_id) then 'deleted'
    when exists (select 1 from public.kobunlog_posts where owner_id = auth.uid() and source_draft = p_id) then 'published'
    when exists (select 1 from public.kobunlog_drafts where owner_id = auth.uid() and id = p_id) then 'private'
    else 'missing'
  end;
$$;

create function public.kobunlog_delete_draft(p_id uuid, p_scope text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  draft_owner uuid;
  post uuid;
  actual_scope text;
begin
  if owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_scope is null or p_scope not in ('local','private','published') then
    raise exception 'Invalid scope' using errcode = '22023';
  end if;
  -- Serializes a revision-zero save, including one from an old tab.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 0));
  select post_id into post from public.kobunlog_deleted_drafts where owner_id = owner and draft_id = p_id;
  if found then return jsonb_build_object('id', p_id, 'postId', post); end if;

  -- Publication also locks this draft row. Check the scope after taking the lock.
  select owner_id into draft_owner from public.kobunlog_drafts where id = p_id for update;
  if found then
    if draft_owner <> owner then return null; end if;
    select id into post from public.kobunlog_posts where source_draft = p_id and owner_id = owner;
    actual_scope := case when post is null then 'private' else 'published' end;
  else
    if p_scope <> 'local' then return null; end if;
    actual_scope := 'local';
  end if;
  if actual_scope <> p_scope then raise exception 'Deletion scope changed' using errcode = 'P0409'; end if;

  insert into public.kobunlog_deleted_drafts(owner_id, draft_id, post_id) values(owner, p_id, post);
  delete from public.kobunlog_posts where id = post and owner_id = owner;
  delete from public.kobunlog_drafts where id = p_id and owner_id = owner;
  return jsonb_build_object('id', p_id, 'postId', post);
end $$;

create function public.kobunlog_deleted_draft_ids() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(draft_id), '[]'::jsonb)
  from public.kobunlog_deleted_drafts where owner_id = auth.uid();
$$;

create function public.kobunlog_post_was_deleted(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.kobunlog_deleted_drafts where post_id = p_id);
$$;

create function public.kobunlog_post_reaction_counts(p_posts uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(post.id, coalesce(counts.by_kind, '{}'::jsonb)), '{}'::jsonb)
  from public.kobunlog_posts post
  left join (
    select post_id, jsonb_object_agg(reaction_id, total) as by_kind
    from (
      select post_id, reaction_id, count(*) as total
      from public.kobunlog_reactions where post_id = any(p_posts)
      group by post_id, reaction_id
    ) grouped
    group by post_id
  ) counts on counts.post_id = post.id
  where post.id = any(p_posts);
$$;

revoke all on function public.kobunlog_draft_scope(uuid), public.kobunlog_delete_draft(uuid,text),
  public.kobunlog_deleted_draft_ids(), public.kobunlog_post_was_deleted(uuid),
  public.kobunlog_post_reaction_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.kobunlog_draft_scope(uuid), public.kobunlog_delete_draft(uuid,text),
  public.kobunlog_deleted_draft_ids() to authenticated;
grant execute on function public.kobunlog_post_was_deleted(uuid),
  public.kobunlog_post_reaction_counts(uuid[]) to service_role;
commit;
