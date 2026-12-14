-- I Commit! database, part 9: the travel island in Our Tree.
-- Run once in Supabase → SQL Editor (safe to run again). Until it has run, the app keeps the
-- world map's list and the Notion link on each device only; afterwards they're shared by everyone in the tree.
--
-- pacts.trips:      the places on your world map, as a list of { id, country, place, month, been }.
-- pacts.notion_url: the link to your travel page in Notion (countries & places, then cities & events).
-- Everyone in a tree can already update its row ("rename your pact" policy in schema.sql).

alter table public.pacts add column if not exists trips jsonb not null default '[]'::jsonb;
alter table public.pacts add column if not exists notion_url text;

alter table public.pacts drop constraint if exists pacts_trips_ok;
alter table public.pacts add constraint pacts_trips_ok
  check (jsonb_typeof(trips) = 'array' and jsonb_array_length(trips) <= 300 and pg_column_size(trips) < 100000);

alter table public.pacts drop constraint if exists pacts_notion_url_ok;
alter table public.pacts add constraint pacts_notion_url_ok
  check (notion_url is null or (char_length(notion_url) <= 500
    and notion_url ~ '^https://([a-z0-9-]+\.)*(notion\.so|notion\.site|notion\.com)/'));
