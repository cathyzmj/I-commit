-- I Commit! database, part 10: the whiteboard in Grow a tree, where you leave each other messages.
-- Run once in Supabase → SQL Editor, after schema.sql and safety.sql (safe to run again).
--
-- pact_messages: what's written on your tree's whiteboard. Everyone in the tree can read it; you write as
--   yourself and can only wipe off your own. It stays until it's wiped off.

create table if not exists public.pact_messages (
  pact_id uuid not null references public.pacts on delete cascade,
  id uuid not null default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade default auth.uid(),
  body text not null check (char_length(btrim(body)) > 0 and char_length(body) <= 300),
  created_at timestamptz not null default now(),
  primary key (pact_id, id) -- the tree comes first so live updates can be filtered by it, deletions included
);
create index if not exists pact_messages_newest on public.pact_messages (pact_id, created_at desc);

alter table public.pact_messages enable row level security;

drop policy if exists "read the whiteboard" on public.pact_messages;
create policy "read the whiteboard" on public.pact_messages for select to authenticated
  using (public.in_pact(pact_id));
drop policy if exists "write on the whiteboard" on public.pact_messages;
create policy "write on the whiteboard" on public.pact_messages for insert to authenticated
  with check (user_id = auth.uid() and public.in_pact(pact_id));
drop policy if exists "wipe off your own" on public.pact_messages;
create policy "wipe off your own" on public.pact_messages for delete to authenticated using (user_id = auth.uid());

-- Leaving a tree takes your messages with you.
create or replace function public.drop_messages_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.pact_messages where pact_id = old.pact_id and user_id = old.user_id;
  return old;
end $$;
drop trigger if exists messages_leave_with_you on public.pact_members;
create trigger messages_leave_with_you after delete on public.pact_members for each row execute function public.drop_messages_on_leave();

-- A report (safety.sql) also keeps the last messages that person left on a whiteboard you share.
create or replace function public.report_board() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.shared := new.shared || jsonb_build_object('board', (select coalesce(jsonb_agg(b.body), '[]'::jsonb) from (
    select m.body from public.pact_messages m where m.user_id = new.reported and public.in_pact(m.pact_id)
    order by m.created_at desc limit 20) b));
  return new;
end $$;
do $$ begin
  if to_regclass('public.reports') is not null then
    drop trigger if exists report_keeps_board on public.reports;
    create trigger report_keeps_board before insert on public.reports for each row execute function public.report_board();
  end if;
end $$;

do $$ begin
  begin alter publication supabase_realtime add table public.pact_messages; exception when duplicate_object then null; end;
end $$;
