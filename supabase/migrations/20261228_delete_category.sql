begin;
-- The existing foreign key cascades to membership rows only.
create function public.kobunlog_delete_category(p_id uuid, p_revision integer)
returns uuid language sql security definer set search_path = '' as $$
  delete from public.kobunlog_categories
  where id = p_id and owner_id = auth.uid() and revision = p_revision
  returning id;
$$;
revoke all on function public.kobunlog_delete_category(uuid,integer) from public, anon;
grant execute on function public.kobunlog_delete_category(uuid,integer) to authenticated;
commit;
