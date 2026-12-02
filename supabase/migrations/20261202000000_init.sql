-- Flygtrim: flights and settings per user.
-- Every row belongs to a user (auth.users) and is protected by row level security.

create table if not exists public.flights (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  flight_date   date not null,
  dep_airport   text not null default '' check (char_length(dep_airport) <= 8),
  arr_airport   text not null default '' check (char_length(arr_airport) <= 8),
  off_time      text not null default '' check (off_time ~ '^([0-9]{4})?$'),
  on_time       text not null default '' check (on_time ~ '^([0-9]{4})?$'),
  flight_hours  numeric(5,2) not null check (flight_hours > 0 and flight_hours <= 24),
  role          text not null check (role in ('dual', 'solo', 'pic')),
  landings      integer not null default 0 check (landings between 0 and 200),
  remarks       text not null default '' check (char_length(remarks) <= 200),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists flights_user_date on public.flights (user_id, flight_date);

create table if not exists public.settings (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  cert_date     date,
  rep_deadline  date,
  updated_at    timestamptz not null default now()
);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists flights_touch on public.flights;
create trigger flights_touch before update on public.flights
  for each row execute function public.touch_updated_at();

drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

alter table public.flights enable row level security;
alter table public.settings enable row level security;

drop policy if exists "own flights select" on public.flights;
drop policy if exists "own flights insert" on public.flights;
drop policy if exists "own flights update" on public.flights;
drop policy if exists "own flights delete" on public.flights;
create policy "own flights select" on public.flights for select to authenticated using (user_id = (select auth.uid()));
create policy "own flights insert" on public.flights for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own flights update" on public.flights for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own flights delete" on public.flights for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "own settings select" on public.settings;
drop policy if exists "own settings insert" on public.settings;
drop policy if exists "own settings update" on public.settings;
create policy "own settings select" on public.settings for select to authenticated using (user_id = (select auth.uid()));
create policy "own settings insert" on public.settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own settings update" on public.settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Called by the Home Assistant keep-alive ping that stops a free-tier project from pausing.
create or replace function public.ping() returns text
language sql stable as $$ select 'pong'::text $$;
grant execute on function public.ping() to anon, authenticated;
