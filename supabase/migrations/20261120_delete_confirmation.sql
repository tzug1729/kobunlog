-- Apply after 20261119_article_management.sql.
begin;

-- Retire the overload that can delete without confirming a revision.
drop function public.kobunlog_delete_draft(uuid, text);
drop function public.kobunlog_draft_scope(uuid);

create function public.kobunlog_delete_preview(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object(
      'scope', case when post.id is null then 'private' else 'published' end,
      'title', draft.title,
      'revision', draft.revision,
      'excerpt', case when btrim(draft.title) = '' then left(ltrim(draft.body, E' \t\r\n　'), 40) else '' end,
      'createdAt', draft.created_at
    )
    from public.kobunlog_drafts draft
    left join public.kobunlog_posts post on post.source_draft = draft.id and post.owner_id = draft.owner_id
    where draft.id = p_id and draft.owner_id = auth.uid()),
    jsonb_build_object('scope', case
      when exists (select 1 from public.kobunlog_deleted_drafts where owner_id = auth.uid() and draft_id = p_id)
        then 'deleted'
      else 'missing' end)
  );
$$;

create function public.kobunlog_delete_draft(p_id uuid, p_scope text, p_revision bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  draft public.kobunlog_drafts%rowtype;
  post uuid;
  actual_scope text;
begin
  if owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_scope is null or p_scope not in ('local','private','published')
    or p_revision is null or (p_scope = 'local' and p_revision <> 0)
    or (p_scope <> 'local' and p_revision <= 0) then
    raise exception 'Invalid scope' using errcode = '22023';
  end if;
  -- Serializes a revision-zero save, including one from an old tab.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 0));
  select post_id into post from public.kobunlog_deleted_drafts where owner_id = owner and draft_id = p_id;
  if found then return jsonb_build_object('id', p_id, 'postId', post); end if;

  -- Publication also locks this draft row. Check the scope after taking the lock.
  select * into draft from public.kobunlog_drafts where id = p_id for update;
  if found then
    if draft.owner_id <> owner then return null; end if;
    if draft.revision <> p_revision then
      raise exception 'Deletion revision changed' using errcode = 'P0412';
    end if;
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

revoke all on function public.kobunlog_delete_preview(uuid), public.kobunlog_delete_draft(uuid,text,bigint)
  from public, anon, authenticated;
grant execute on function public.kobunlog_delete_preview(uuid), public.kobunlog_delete_draft(uuid,text,bigint)
  to authenticated;
commit;
