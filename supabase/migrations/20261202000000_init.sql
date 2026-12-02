-- Flygtrim: flygpass och inställningar per användare.
-- Varje rad tillhör en användare (auth.users) och skyddas av row level security.

create table if not exists public.flights (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  datum       date not null,
  fran        text not null default '' check (char_length(fran) <= 8),
  till        text not null default '' check (char_length(till) <= 8),
  av          text not null default '' check (av ~ '^([0-9]{4})?$'),
  pa          text not null default '' check (pa ~ '^([0-9]{4})?$'),
  tid         numeric(5,2) not null check (tid > 0 and tid <= 24),
  funktion    text not null check (funktion in ('dual', 'solo', 'pic')),
  landningar  integer not null default 0 check (landningar between 0 and 200),
  anm         text not null default '' check (char_length(anm) <= 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists flights_user_datum on public.flights (user_id, datum);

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

drop policy if exists "egna pass läsa" on public.flights;
drop policy if exists "egna pass skapa" on public.flights;
drop policy if exists "egna pass ändra" on public.flights;
drop policy if exists "egna pass ta bort" on public.flights;
create policy "egna pass läsa" on public.flights for select to authenticated using (user_id = (select auth.uid()));
create policy "egna pass skapa" on public.flights for insert to authenticated with check (user_id = (select auth.uid()));
create policy "egna pass ändra" on public.flights for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "egna pass ta bort" on public.flights for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "egna inställningar läsa" on public.settings;
drop policy if exists "egna inställningar skapa" on public.settings;
drop policy if exists "egna inställningar ändra" on public.settings;
create policy "egna inställningar läsa" on public.settings for select to authenticated using (user_id = (select auth.uid()));
create policy "egna inställningar skapa" on public.settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy "egna inställningar ändra" on public.settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Används av Home Assistant-pingen som håller gratisprojektet vaket.
create or replace function public.ping() returns text
language sql stable as $$ select 'pong'::text $$;
grant execute on function public.ping() to anon, authenticated;
