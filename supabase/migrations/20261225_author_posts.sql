-- A public article identifies its author without publishing authentication IDs.
create or replace function public.kobunlog_author_posts(p_article uuid)
returns table(id uuid, title text, body text, author_name text, published_at timestamptz, updated_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select article.id, article.title, article.body, article.author_name, article.published_at, article.updated_at
  from public.kobunlog_posts article
  join public.kobunlog_posts anchor on anchor.owner_id = article.owner_id
  where anchor.id = p_article
  order by article.published_at desc, article.id
  limit 100;
$$;
revoke all on function public.kobunlog_author_posts(uuid) from public, anon, authenticated;
grant execute on function public.kobunlog_author_posts(uuid) to service_role;
