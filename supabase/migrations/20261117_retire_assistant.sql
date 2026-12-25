-- Retire the removed writing assistant. Existing posts and drafts stay intact.
begin;
-- Historical counters belong only to the retired feature.
delete from public.kobunlog_usage where scope like 'translation:%';
create or replace function public.kobunlog_reserve_usage(p_owner uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  jst timestamp := clock_timestamp() at time zone 'Asia/Tokyo';
  daily text; monthly text; person_scope text; person_used integer; site_used integer; cap integer;
begin
  if p_kind <> 'jev' or p_owner is null then raise exception 'invalid kind'; end if;
  if not exists(select 1 from auth.users where id = p_owner) then raise exception 'unknown owner'; end if;
  daily := to_char(jst,'YYYY-MM-DD'); monthly := to_char(jst,'YYYY-MM');
  person_scope := p_kind || ':' || p_owner::text; cap := 5;
  perform pg_advisory_xact_lock(20261117,1);
  select used into person_used from public.kobunlog_usage where scope = person_scope and period = daily;
  select used into site_used from public.kobunlog_usage where scope = 'jev:site' and period = monthly;
  person_used := coalesce(person_used,0); site_used := coalesce(site_used,0);
  if person_used >= cap then return jsonb_build_object('allowed',false,'error','daily-limit'); end if;
  if p_kind = 'jev' and site_used >= 150 then return jsonb_build_object('allowed',false,'error','monthly-limit'); end if;
  insert into public.kobunlog_usage(scope,period,used) values(person_scope,daily,1)
    on conflict(scope,period) do update set used = public.kobunlog_usage.used + 1;
  if p_kind = 'jev' then
    insert into public.kobunlog_usage(scope,period,used) values('jev:site',monthly,1)
      on conflict(scope,period) do update set used = public.kobunlog_usage.used + 1;
  end if;
  return jsonb_build_object('allowed',true,'remaining',cap-person_used-1);
end $$;

commit;
