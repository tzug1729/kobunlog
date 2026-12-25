-- One reaction per published post, person, and kind. No private identities exposed.
begin;
create table if not exists public.kobunlog_reactions (
  post_id uuid not null references public.kobunlog_posts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  reaction_id text not null check (reaction_id ~ '^[a-z][a-z0-9_]{0,31}$'),
  created_at timestamptz not null default now(),
  primary key(post_id, owner_id, reaction_id)
);
alter table public.kobunlog_reactions enable row level security;
revoke all on public.kobunlog_reactions from public, anon, authenticated;

create or replace function public.kobunlog_read_reactions(p_post uuid, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare counts jsonb; selected jsonb;
begin
  if not exists(select 1 from public.kobunlog_posts where id = p_post) then raise exception 'post missing'; end if;
  select coalesce(jsonb_object_agg(reaction_id, total), '{}'::jsonb) into counts from
    (select reaction_id, count(*) as total from public.kobunlog_reactions where post_id = p_post group by reaction_id) as totals;
  select coalesce(jsonb_agg(reaction_id order by reaction_id), '[]'::jsonb) into selected
    from public.kobunlog_reactions where post_id = p_post and owner_id = p_owner;
  return jsonb_build_object('counts', counts, 'selected', selected);
end $$;

create or replace function public.kobunlog_set_reaction(p_post uuid, p_owner uuid, p_reaction text, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_owner is null or not exists(select 1 from auth.users where id = p_owner) then raise exception 'owner missing'; end if;
  if p_reaction is null or p_reaction !~ '^[a-z][a-z0-9_]{0,31}$' or p_active is null then raise exception 'invalid input'; end if;
  if not exists(select 1 from public.kobunlog_posts where id = p_post) then raise exception 'post missing'; end if;
  if p_active then
    insert into public.kobunlog_reactions(post_id,owner_id,reaction_id) values(p_post,p_owner,p_reaction) on conflict do nothing;
  else
    delete from public.kobunlog_reactions where post_id = p_post and owner_id = p_owner and reaction_id = p_reaction;
  end if;
  return public.kobunlog_read_reactions(p_post,p_owner);
end $$;
revoke all on function public.kobunlog_read_reactions(uuid,uuid) from public, anon, authenticated;
revoke all on function public.kobunlog_set_reaction(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.kobunlog_read_reactions(uuid,uuid) to service_role;
grant execute on function public.kobunlog_set_reaction(uuid,uuid,text,boolean) to service_role;
commit;
