-- Blog-only schema for the Supabase migration.
-- Run this in the Supabase SQL editor (or `supabase db execute --file ...`).
-- Scope: only the public blog. Other site modules keep using Vercel Blob/local JSON.

create extension if not exists pgcrypto;

create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  slug text not null unique,
  persona text not null default 'artist',
  content text not null default '',
  excerpt text not null default '',
  cover_image text not null default '',
  tags text[] not null default '{}',
  category text not null default '',
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  seo_title text not null default '',
  seo_description text not null default '',
  seo_keywords text[] not null default '{}',
  read_time integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.blog_posts
  add column if not exists read_time integer not null default 1;

create index if not exists blog_posts_status_published_idx
  on public.blog_posts (status, published_at desc nulls last);

create index if not exists blog_posts_status_created_idx
  on public.blog_posts (status, created_at desc);

create index if not exists blog_posts_category_idx
  on public.blog_posts (category)
  where status = 'published';

create index if not exists blog_posts_tags_idx
  on public.blog_posts using gin (tags);

create or replace function public.set_blog_posts_updated_at()
returns trigger
language plpgsql
as $$
begin
  -- Preserve an explicitly supplied updated_at (used by the migration import).
  -- Normal app updates send a new timestamp and therefore keep it too.
  if new.updated_at is not distinct from old.updated_at then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists blog_posts_set_updated_at on public.blog_posts;

create trigger blog_posts_set_updated_at
before update on public.blog_posts
for each row
execute function public.set_blog_posts_updated_at();

-- The website talks to Supabase only through the service role on the server.
-- Do not expose this table to anon/authenticated clients.
alter table public.blog_posts enable row level security;
revoke all on table public.blog_posts from anon, authenticated;
grant all on table public.blog_posts to service_role;

-- Optional, but useful for category/tag counters without downloading every row.
create or replace view public.blog_category_counts
with (security_invoker = true)
as
select category, count(*)::int as count
from public.blog_posts
where status = 'published' and category <> ''
group by category;

create or replace view public.blog_tag_counts
with (security_invoker = true)
as
select tag, count(*)::int as count
from public.blog_posts, unnest(tags) as tag
where status = 'published'
group by tag;
