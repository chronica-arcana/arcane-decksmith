-- Gespeicherte Simulationsstände der 3D-Synergie-Ansicht (je Deck beliebig viele, eindeutig über den Namen).
--
-- Ausführen: Supabase Dashboard → SQL Editor → New query → einfügen → Run (mehrfach ausführbar).
-- Voraussetzung: Tabelle public.decks (20261005000000_init.sql)

create table if not exists public.deck_simulations (
  user_id uuid not null,
  deck_id text not null,
  name text not null check (char_length(name) between 1 and 80),
  data jsonb not null,
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  primary key (user_id, deck_id, name),
  -- Wird das Deck (oder das Konto) gelöscht, verschwinden auch seine Stände
  foreign key (user_id, deck_id) references public.decks (user_id, deck_id) on delete cascade,
  constraint deck_simulations_valid check (
    case when jsonb_typeof(data -> 'added') = 'array' then jsonb_array_length(data -> 'added') <= 500 else false end
    and case when jsonb_typeof(data -> 'removed') = 'array' then jsonb_array_length(data -> 'removed') <= 500 else false end
    and case when jsonb_typeof(data -> 'swaps') = 'array' then jsonb_array_length(data -> 'swaps') <= 500 else false end
    and coalesce(jsonb_typeof(data -> 'score') = 'number', true)
    and octet_length(data::text) <= 1048576
  )
);

alter table public.deck_simulations enable row level security;
revoke all on public.deck_simulations from anon;
grant select, insert, update, delete on public.deck_simulations to authenticated, service_role;

drop policy if exists deck_simulations_own on public.deck_simulations;
create policy deck_simulations_own on public.deck_simulations
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
