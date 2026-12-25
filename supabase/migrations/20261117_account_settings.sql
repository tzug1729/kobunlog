-- Apply AFTER the user-authorized development data reset and earlier migrations.
begin;
alter table public.kobunlog_profiles drop constraint kobunlog_profiles_handle_check;
alter table public.kobunlog_profiles drop constraint kobunlog_profiles_display_name_check;
alter table public.kobunlog_profiles add constraint kobunlog_profiles_handle_check check(handle ~ '^[a-z0-9_-]{3,24}$');
alter table public.kobunlog_profiles add constraint kobunlog_profiles_display_name_check check(display_name ~ '^[A-Za-z0-9_-]{3,24}$' and lower(display_name)=handle);
-- Kept as legacy storage columns; both represent the same unique username.
create or replace function public.kobunlog_create_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare chosen text := new.raw_user_meta_data->>'username';
begin
  if chosen is null or chosen !~ '^[A-Za-z0-9_-]{3,24}$' then raise exception 'invalid username' using errcode='23514'; end if;
  insert into public.kobunlog_profiles(id,display_name,handle) values(new.id,chosen,lower(chosen));
  return new;
end $$;
revoke all on function public.kobunlog_handle_available(text) from anon, authenticated;

-- The unique canonical address is private and follows auth.users in the same
-- transaction. Concurrent signup/confirmed email changes cannot create duplicates.
create table public.kobunlog_account_emails (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 email text not null unique check(email=lower(email))
);
insert into public.kobunlog_account_emails(owner_id,email) select id,lower(email) from auth.users where email is not null;
alter table public.kobunlog_account_emails enable row level security;
revoke all on public.kobunlog_account_emails from public,anon,authenticated;
grant all on public.kobunlog_account_emails to service_role;
create function public.kobunlog_track_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.email is null or new.email ~ '[^ -~]' then raise exception 'invalid email' using errcode='23514'; end if;
 insert into public.kobunlog_account_emails(owner_id,email) values(new.id,lower(new.email))
 on conflict(owner_id) do update set email=excluded.email;
 return new;
end $$;
revoke all on function public.kobunlog_track_email() from public,anon,authenticated;
create trigger kobunlog_track_email after insert or update of email on auth.users for each row execute function public.kobunlog_track_email();

create function public.kobunlog_signup_available(p_username text,p_email text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('username',p_username ~ '^[A-Za-z0-9_-]{3,24}$' and not exists(select 1 from public.kobunlog_profiles where handle=lower(p_username)),
 'email',not exists(select 1 from public.kobunlog_account_emails where email=lower(p_email)));
$$;
revoke all on function public.kobunlog_signup_available(text,text) from public,anon,authenticated;
grant execute on function public.kobunlog_signup_available(text,text) to service_role;
create function public.kobunlog_rename(p_username text)
returns void language plpgsql security definer set search_path='' as $$
declare owner uuid := auth.uid();
begin
 if owner is null or p_username is null or p_username !~ '^[A-Za-z0-9_-]{3,24}$' then raise exception 'invalid username'; end if;
 update public.kobunlog_profiles set display_name=p_username,handle=lower(p_username) where id=owner;
 if not found then raise exception 'profile not found'; end if;
 update public.kobunlog_posts set author_name=p_username,author_handle=lower(p_username) where owner_id=owner;
end $$;
revoke all on function public.kobunlog_rename(text) from public,anon;
grant execute on function public.kobunlog_rename(text) to authenticated;

create table public.kobunlog_password_proofs (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 session_hash text not null check(session_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz not null
);
alter table public.kobunlog_password_proofs enable row level security;
revoke all on public.kobunlog_password_proofs from public,anon,authenticated;
grant all on public.kobunlog_password_proofs to service_role;
create function public.kobunlog_password_proof(p_owner uuid,p_session text,p_action text)
returns boolean language plpgsql security definer set search_path='' as $$
declare matched uuid;
begin
 if p_action='verify' then
  insert into public.kobunlog_password_proofs(owner_id,session_hash,expires_at) values(p_owner,p_session,clock_timestamp()+interval '5 minutes')
  on conflict(owner_id) do update set session_hash=excluded.session_hash,expires_at=excluded.expires_at;
  return true;
 elsif p_action='consume' then
  delete from public.kobunlog_password_proofs where owner_id=p_owner and session_hash=p_session and expires_at>clock_timestamp() returning owner_id into matched;
  return matched is not null;
 elsif p_action='clear' then
  delete from public.kobunlog_password_proofs where owner_id=p_owner;
  return true;
 end if;
 raise exception 'invalid action';
end $$;
revoke all on function public.kobunlog_password_proof(uuid,text,text) from public,anon,authenticated;
grant execute on function public.kobunlog_password_proof(uuid,text,text) to service_role;
commit;
