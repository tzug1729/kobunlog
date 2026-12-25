-- Apply once, after 20261114_private_drafts.sql. No public data access added.
begin;
create table public.kobunlog_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 30),
  handle text not null unique check (handle ~ '^[a-z][a-z0-9_]{2,39}$'),
  created_at timestamptz not null default now()
);
alter table public.kobunlog_profiles enable row level security;
revoke all on public.kobunlog_profiles from anon, authenticated;
grant select on public.kobunlog_profiles to authenticated;
create policy kobunlog_profiles_self on public.kobunlog_profiles
  for select to authenticated using ((select auth.uid()) = id);

-- Preserve existing accounts; no fabricated display name or email disclosure.
insert into public.kobunlog_profiles(id, display_name, handle)
  select id, '名なし', 'u_' || replace(id::text, '-', '') from auth.users;

create function public.kobunlog_handle_available(p_handle text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_handle ~ '^[a-z][a-z0-9_]{2,23}$'
    and not exists (select 1 from public.kobunlog_profiles where handle = p_handle);
$$;
revoke all on function public.kobunlog_handle_available(text) from public;
grant execute on function public.kobunlog_handle_available(text) to anon, authenticated;

-- The uniqueness constraint is authoritative even for concurrent registrations.
-- Failure rolls back the new auth user as well as the profile.
create function public.kobunlog_create_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  chosen_name text := btrim(new.raw_user_meta_data ->> 'display_name');
  chosen_handle text := lower(btrim(new.raw_user_meta_data ->> 'handle'));
begin
  if chosen_name is null or char_length(chosen_name) not between 1 and 30
    or chosen_name ~ '[[:cntrl:]]'
    or chosen_handle is null or chosen_handle !~ '^[a-z][a-z0-9_]{2,23}$' then
    raise exception 'Invalid profile' using errcode = '23514';
  end if;
  insert into public.kobunlog_profiles(id, display_name, handle)
    values (new.id, chosen_name, chosen_handle);
  return new;
end;
$$;
revoke all on function public.kobunlog_create_profile() from public, anon, authenticated;
create trigger kobunlog_create_profile after insert on auth.users
  for each row execute procedure public.kobunlog_create_profile();
commit;
