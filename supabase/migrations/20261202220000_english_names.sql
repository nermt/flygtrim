-- Renames the Swedish column, index and policy names from the first version of the init migration
-- to English. Safe to run on any database: every step only runs if the old name still exists,
-- so it is a no-op on a database created from the current (English) init migration.

do $$
declare
  renames constant text[][] := array[
    ['datum', 'flight_date'],
    ['fran', 'dep_airport'],
    ['till', 'arr_airport'],
    ['av', 'off_time'],
    ['pa', 'on_time'],
    ['tid', 'flight_hours'],
    ['funktion', 'role'],
    ['landningar', 'landings'],
    ['anm', 'remarks']
  ];
  i int;
begin
  for i in 1 .. array_length(renames, 1) loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'flights' and column_name = renames[i][1]
    ) then
      execute format('alter table public.flights rename column %I to %I', renames[i][1], renames[i][2]);
    end if;
  end loop;
end $$;

alter index if exists public.flights_user_datum rename to flights_user_date;

do $$
declare
  renames constant text[][] := array[
    ['flights', 'egna pass läsa', 'own flights select'],
    ['flights', 'egna pass skapa', 'own flights insert'],
    ['flights', 'egna pass ändra', 'own flights update'],
    ['flights', 'egna pass ta bort', 'own flights delete'],
    ['settings', 'egna inställningar läsa', 'own settings select'],
    ['settings', 'egna inställningar skapa', 'own settings insert'],
    ['settings', 'egna inställningar ändra', 'own settings update']
  ];
  i int;
begin
  for i in 1 .. array_length(renames, 1) loop
    if exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = renames[i][1] and policyname = renames[i][2]
    ) then
      execute format('alter policy %I on public.%I rename to %I', renames[i][2], renames[i][1], renames[i][3]);
    end if;
  end loop;
end $$;
