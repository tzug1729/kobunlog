begin;

create table public.kobunlog_categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64 and name ~ '[^[:space:]　]' and name !~ '[[:cntrl:]]'),
  revision integer not null default 1,
  unique (owner_id, name),
  unique (owner_id, id)
);

alter table public.kobunlog_drafts add unique (owner_id, id);
create table public.kobunlog_category_drafts (
  owner_id uuid not null,
  category_id uuid not null,
  draft_id uuid not null,
  primary key (owner_id, category_id, draft_id),
  foreign key (owner_id, category_id) references public.kobunlog_categories(owner_id, id) on delete cascade,
  foreign key (owner_id, draft_id) references public.kobunlog_drafts(owner_id, id) on delete cascade
);
create index kobunlog_category_by_draft on public.kobunlog_category_drafts(owner_id, draft_id);

alter table public.kobunlog_categories enable row level security;
alter table public.kobunlog_category_drafts enable row level security;
revoke all on public.kobunlog_categories, public.kobunlog_category_drafts from public, anon, authenticated;

create function public.kobunlog_categories_list() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'revision', c.revision,
        'draftIds', array(select draft_id from public.kobunlog_category_drafts
                          where owner_id = auth.uid() and category_id = c.id)
      ) order by c.name)
      from public.kobunlog_categories c where c.owner_id = auth.uid()
    ), '[]'::jsonb),
    'drafts', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', coalesce(nullif(title,''), left(body, 16)))
                       order by updated_at desc, id)
      from public.kobunlog_drafts where owner_id = auth.uid()
    ), '[]'::jsonb)
  )
$$;

create function public.kobunlog_save_category(p_id uuid, p_name text, p_revision integer, p_drafts uuid[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  saved public.kobunlog_categories;
begin
  if actor is null or p_drafts is null then
    raise exception 'Invalid request' using errcode = '42501';
  end if;
  if p_id is null and p_revision = 0 then
    insert into public.kobunlog_categories(owner_id, name)
      values (actor, btrim(p_name, ' 　')) returning * into saved;
  else
    update public.kobunlog_categories set name = btrim(p_name, ' 　'), revision = revision + 1
      where owner_id = actor and id = p_id and revision = p_revision returning * into saved;
    if not found then return null; end if;
    delete from public.kobunlog_category_drafts where owner_id = actor and category_id = saved.id;
  end if;

  -- Both composite foreign keys enforce ownership, including during concurrent deletion.
  insert into public.kobunlog_category_drafts(owner_id, category_id, draft_id)
    select actor, saved.id, unnest(p_drafts);
  return jsonb_build_object('id', saved.id, 'name', saved.name, 'revision', saved.revision, 'draftIds', p_drafts);
end;
$$;

revoke all on function public.kobunlog_categories_list(), public.kobunlog_save_category(uuid,text,integer,uuid[]) from public, anon;
grant execute on function public.kobunlog_categories_list(), public.kobunlog_save_category(uuid,text,integer,uuid[]) to authenticated;
commit;
