begin;
insert into storage.buckets(id,name,public) values ('cover-image','cover-image',false)
  on conflict (id) do nothing;
do $$ begin
  if exists(select 1 from storage.buckets where id='cover-image' and public) then
    raise exception 'A private cover-image bucket is required';
  end if;
end $$;
alter table public.kobunlog_posts add column cover_image_key text unique;
create function public.kobunlog_publish_cover(p_owner uuid,p_draft uuid,p_revision bigint,p_hash text,p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  result := public.kobunlog_publish(p_owner,p_draft,p_revision,p_hash);
  update public.kobunlog_posts set cover_image_key=p_key,updated_at=clock_timestamp()
    where id=(result->>'id')::uuid and owner_id=p_owner;
  if not found then raise exception 'missing post'; end if;
  return result || jsonb_build_object('coverImageKey',p_key);
end $$;
revoke all on function public.kobunlog_publish_cover(uuid,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.kobunlog_publish_cover(uuid,uuid,bigint,text,text) to service_role;
commit;
