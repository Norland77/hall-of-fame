-- Зал слави: схема бази для Supabase.
-- Запусти цей файл один раз: Supabase → SQL Editor → New query → встав увесь текст → Run.

-- ---------- Ігри ----------
create table if not exists public.games (
  id             bigint generated always as identity primary key,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title          text not null check (char_length(title) between 1 and 200),
  release_year   smallint,
  igdb_id        bigint,
  igdb_cover     text check (igdb_cover ~ '^[a-z0-9]{1,40}$'),
  custom_cover   text,
  hue            smallint not null default 210 check (hue between 0 and 359),
  status         text not null check (status in ('done', 'drop')),
  drop_progress  smallint check (drop_progress between 0 and 100),
  drop_date      date,
  difficulty     text not null default 'normal' check (difficulty in ('easy', 'normal', 'hard', 'max')),
  ach_got        integer check (ach_got >= 0),
  ach_total      integer check (ach_total >= 0),
  score          numeric(3, 1) not null check (score between 1 and 10),
  tags           text[] not null default '{}',
  review         text check (char_length(review) <= 5000),
  no_dlc         boolean not null default false,
  pinned         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------- Проходження (етапи: сюжет → DLC → 100%) ----------
create table if not exists public.runs (
  id          bigint generated always as identity primary key,
  game_id     bigint not null references public.games (id) on delete cascade,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  platform    text not null check (char_length(platform) between 1 and 40),
  hours       integer not null default 0 check (hours >= 0),
  story_at    date,
  dlc_at      date,
  full_at     date,
  created_at  timestamptz not null default now()
);
create index if not exists runs_game_id_idx on public.runs (game_id);

-- updated_at оновлюється сам
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists games_touch on public.games;
create trigger games_touch before update on public.games
  for each row execute function public.touch_updated_at();

-- ---------- Дозволи для API ----------
-- Нові проєкти Supabase не відкривають нові таблиці для API автоматично, тому видаємо явно.
-- Що саме можна робити з кожним рядком, далі обмежують правила RLS.
grant usage on schema public to anon, authenticated;
grant select on public.games, public.runs to anon, authenticated;
grant insert, update, delete on public.games, public.runs to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------- Доступ (Row Level Security) ----------
-- Читати можуть усі (зал публічний), змінювати — лише власник запису.
alter table public.games enable row level security;
alter table public.runs  enable row level security;

drop policy if exists "games: public read"  on public.games;
drop policy if exists "games: owner insert" on public.games;
drop policy if exists "games: owner update" on public.games;
drop policy if exists "games: owner delete" on public.games;
create policy "games: public read"  on public.games for select using (true);
create policy "games: owner insert" on public.games for insert to authenticated with check (owner = auth.uid());
create policy "games: owner update" on public.games for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "games: owner delete" on public.games for delete to authenticated using (owner = auth.uid());

drop policy if exists "runs: public read"  on public.runs;
drop policy if exists "runs: owner insert" on public.runs;
drop policy if exists "runs: owner update" on public.runs;
drop policy if exists "runs: owner delete" on public.runs;
create policy "runs: public read"  on public.runs for select using (true);
create policy "runs: owner insert" on public.runs for insert to authenticated
  with check (owner = auth.uid() and exists (select 1 from public.games g where g.id = game_id and g.owner = auth.uid()));
create policy "runs: owner update" on public.runs for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "runs: owner delete" on public.runs for delete to authenticated using (owner = auth.uid());

-- ---------- Сховище для власних обкладинок ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "covers: owner upload" on storage.objects;
drop policy if exists "covers: owner update" on storage.objects;
drop policy if exists "covers: owner delete" on storage.objects;
create policy "covers: owner upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "covers: owner update" on storage.objects for update to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "covers: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
