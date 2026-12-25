-- Keep accounts, ownership, passwords and article text. Display names may repeat.
begin;
create or replace function public.kobunlog_japanese_name(p_name text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(char_length(p_name) between 1 and 30
   and p_name=btrim(p_name,'　')
   and p_name ~ '^[ぁ-ゖァ-ヺ一-鿿㐀-䶿豈-﫿𠀀-𲎯々〆〇ーゝゞヽヾ゙゚　]+$',false);
$$;
revoke all on function public.kobunlog_japanese_name(text) from public;
grant execute on function public.kobunlog_japanese_name(text) to authenticated,service_role;
alter table public.kobunlog_profiles drop constraint kobunlog_profiles_display_name_check;
alter table public.kobunlog_profiles drop constraint kobunlog_profiles_handle_check;
alter table public.kobunlog_profiles add constraint kobunlog_profiles_handle_check check(handle ~ '^[a-z0-9_-]{3,40}$');
-- Never invent a person's Japanese name from an old Latin identifier.
update public.kobunlog_profiles set display_name='名なし' where not public.kobunlog_japanese_name(display_name);
alter table public.kobunlog_profiles add constraint kobunlog_profiles_display_name_check check(public.kobunlog_japanese_name(display_name));
update public.kobunlog_posts as post set author_name=profile.display_name
 from public.kobunlog_profiles as profile where post.owner_id=profile.id and post.author_name is distinct from profile.display_name;
create or replace function public.kobunlog_create_profile()
returns trigger language plpgsql security definer set search_path='' as $$
declare chosen text := new.raw_user_meta_data->>'display_name';
begin
 if not public.kobunlog_japanese_name(chosen) then raise exception 'invalid display name' using errcode='23514'; end if;
 insert into public.kobunlog_profiles(id,display_name,handle)
  values(new.id,chosen,'u_'||replace(new.id::text,'-',''));
 return new;
end $$;
create or replace function public.kobunlog_signup_available(p_username text,p_email text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('username',public.kobunlog_japanese_name(p_username),
 'namePolicy','japanese-v1',
 'email',not exists(select 1 from public.kobunlog_account_emails where email=lower(p_email)));
$$;
create or replace function public.kobunlog_rename(p_username text)
returns void language plpgsql security definer set search_path='' as $$
declare owner uuid := auth.uid();
begin
 if owner is null or not public.kobunlog_japanese_name(p_username) then raise exception 'invalid display name'; end if;
 update public.kobunlog_profiles set display_name=p_username where id=owner;
 if not found then raise exception 'profile not found'; end if;
 update public.kobunlog_posts set author_name=p_username where owner_id=owner;
end $$;
-- Preserve existing RPC grants: availability is server-only; rename is owner-only.
commit;
