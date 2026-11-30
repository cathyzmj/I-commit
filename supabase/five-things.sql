-- I Commit! database, part 8: "Five things" in Our Tree.
-- Run once in Supabase → SQL Editor after tree.sql (safe to run again).
--
-- pact_five: your five things for a day. Only you can write yours. Your buddy can read a day of yours once
--   they have written theirs for that day (or two days later), so nobody copies.
-- five_days(): who wrote on which day (never what), for the calendar.

create or replace function public.five_ok(t text[]) returns boolean language sql immutable as $$
  select array_ndims(t) = 1 and array_length(t, 1) = 5
    and not exists (select 1 from unnest(t) as x where x is null or char_length(btrim(x)) = 0 or char_length(x) > 140) $$;

create table if not exists public.pact_five (
  pact_id uuid not null references public.pacts on delete cascade,
  user_id uuid not null references public.profiles on delete cascade default auth.uid(),
  day date not null,
  things text[] not null check (public.five_ok(things)),
  updated_at timestamptz not null default now(),
  primary key (pact_id, user_id, day)
);

create or replace function public.wrote_five(p uuid, d date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pact_five where pact_id = p and day = d and user_id = auth.uid()) $$;

create or replace function public.five_days(p uuid) returns table (user_id uuid, day date)
language sql stable security definer set search_path = public as $$
  select f.user_id, f.day from public.pact_five f where f.pact_id = p and public.in_pact(p) $$;

alter table public.pact_five enable row level security;

drop policy if exists "read five things" on public.pact_five;
create policy "read five things" on public.pact_five for select to authenticated
  using (public.in_pact(pact_id) and (user_id = auth.uid() or day < current_date - 1 or public.wrote_five(pact_id, day)));
drop policy if exists "write your five things" on public.pact_five;
create policy "write your five things" on public.pact_five for insert to authenticated
  with check (user_id = auth.uid() and public.in_pact(pact_id));
drop policy if exists "change your five things" on public.pact_five;
create policy "change your five things" on public.pact_five for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.in_pact(pact_id));
drop policy if exists "remove your five things" on public.pact_five;
create policy "remove your five things" on public.pact_five for delete to authenticated using (user_id = auth.uid());

-- Leaving a tree takes your entries with you.
create or replace function public.drop_five_on_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.pact_five where pact_id = old.pact_id and user_id = old.user_id;
  return old;
end $$;
drop trigger if exists five_leaves_with_you on public.pact_members;
create trigger five_leaves_with_you after delete on public.pact_members for each row execute function public.drop_five_on_leave();

do $$ begin
  begin alter publication supabase_realtime add table public.pact_five; exception when duplicate_object then null; end;
end $$;
