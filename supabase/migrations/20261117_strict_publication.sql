-- Every assessment must pass; preserve all existing posts and drafts.
begin;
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
  if jsonb_typeof(checked.result->'passages') is distinct from 'array' then raise exception 'review required'; end if;
  if jsonb_array_length(checked.result->'passages') = 0 then raise exception 'review required'; end if;
  if not (case when jsonb_typeof(checked.result#>'{overall,confidence}') = 'number'
    then (checked.result#>>'{overall,confidence}')::numeric between 0.5 and 1 else false end)
    or exists(select 1 from jsonb_array_elements(checked.result->'passages') as passage
      where passage->>'choice' is distinct from 'classical'
        or not (case when jsonb_typeof(passage->'confidence') = 'number'
          then (passage->>'confidence')::numeric between 0.5 and 1 else false end))
    then raise exception 'review required'; end if;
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
commit;
