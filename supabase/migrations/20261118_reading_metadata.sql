-- Reading metadata and explicit poem-only publication. No existing content is removed.
begin;
-- Existing unknown creation dates remain NULL; never infer them from an edit.
alter table public.kobunlog_drafts add column if not exists created_at timestamptz;
alter table public.kobunlog_drafts alter column created_at set default now();

create or replace function public.kobunlog_post_totals(p_posts uuid[])
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(id,total),'{}'::jsonb) from
    (select post.id, count(reaction.owner_id) as total from public.kobunlog_posts post
      left join public.kobunlog_reactions reaction on reaction.post_id = post.id
      where post.id = any(p_posts) group by post.id) totals;
$$;
create or replace function public.kobunlog_draft_details(p_owner uuid,p_drafts uuid[])
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',draft.id,'created_at',draft.created_at,
    'post_id',post.id,'reaction_total',coalesce(totals.total,0))),'[]'::jsonb)
  from public.kobunlog_drafts draft
  left join public.kobunlog_posts post on post.source_draft = draft.id and post.owner_id = p_owner
  left join lateral (select count(*) as total from public.kobunlog_reactions where post_id=post.id) totals on true
  where draft.owner_id=p_owner and draft.id=any(p_drafts);
$$;
revoke all on function public.kobunlog_post_totals(uuid[]) from public,anon,authenticated;
revoke all on function public.kobunlog_draft_details(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.kobunlog_post_totals(uuid[]) to service_role;
grant execute on function public.kobunlog_draft_details(uuid,uuid[]) to service_role;
create or replace function public.kobunlog_save_draft(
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
      set title = p_title, body = p_body, revision = revision + 1, updated_at = case when (title, body) is distinct from (p_title, p_body) then now() else updated_at end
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

create or replace function public.kobunlog_cache_assessment(p_owner uuid,p_hash text,p_title text,p_body text,p_result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_result->>'revision' is distinct from p_hash then raise exception 'invalid result'; end if;
  if p_result->>'exemption' = 'poem-only-v1' then
    if p_result->'overall' is distinct from 'null'::jsonb or p_result->'passages' is distinct from '[]'::jsonb
      or p_result->'providerCalled' is distinct from 'false'::jsonb then raise exception 'invalid exemption'; end if;
  elsif p_result#>>'{overall,choice}' is null or p_result#>>'{overall,choice}' not in ('classical','other','uncertain') then
    raise exception 'invalid result';
  end if;
  insert into public.kobunlog_assessments(owner_id,content_hash,title,body,result)
  values(p_owner,p_hash,p_title,p_body,p_result) on conflict(owner_id,content_hash) do nothing;
end $$;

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
    or (checked.result#>>'{overall,choice}' is distinct from 'classical' and checked.result->>'exemption' is distinct from 'poem-only-v1') then raise exception 'not assessed'; end if;
  if checked.result->>'exemption' = 'poem-only-v1' then
    if checked.result->'overall' is distinct from 'null'::jsonb or checked.result->'passages' is distinct from '[]'::jsonb
      or checked.result->'providerCalled' is distinct from 'false'::jsonb then raise exception 'invalid exemption'; end if;
  else
  if jsonb_typeof(checked.result->'passages') is distinct from 'array' then raise exception 'review required'; end if;
  if jsonb_array_length(checked.result->'passages') = 0 then raise exception 'review required'; end if;
  if not (case when jsonb_typeof(checked.result#>'{overall,confidence}') = 'number'
    then (checked.result#>>'{overall,confidence}')::numeric between 0.5 and 1 else false end)
    or exists(select 1 from jsonb_array_elements(checked.result->'passages') as passage
      where passage->>'choice' is distinct from 'classical'
        or not (case when jsonb_typeof(passage->'confidence') = 'number'
          then (passage->>'confidence')::numeric between 0.5 and 1 else false end))
    then raise exception 'review required'; end if;
  end if;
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
