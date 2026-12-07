-- I Commit! database: "Report or block" for people you share a tree or a calendar with.
-- Run it once in Supabase → SQL Editor → New query → paste → Run, after all the other parts. Safe to run again.
--
-- Then say who reads the reports: your own sign-in email, as shown in Menu → Account. In a new query:
--   insert into public.app_admins (email) values (lower('you@example.com')) on conflict do nothing;
--
-- Reports arrive in Table Editor → reports, and the app shows that person a notice while any are open.
-- Within 24 hours: remove what's offensive, delete an abusive account in Authentication → Users,
-- then set the report's status to 'done'.
--
-- Who can see what:
--   • your block list: you. Nobody is told they've been blocked.
--   • reports: nobody through the app; only you in the Supabase dashboard.

create table if not exists public.blocks (
  blocker uuid not null references public.profiles on delete cascade default auth.uid(),
  blocked uuid not null references public.profiles on delete cascade,
  name text not null default '',
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter uuid references public.profiles on delete set null,
  reported uuid not null references public.profiles on delete cascade,
  reported_email text not null,
  reason text not null check (reason in ('harassment', 'inappropriate', 'spam', 'other', 'blocked')),
  details text not null default '' check (char_length(details) <= 1000),
  shared jsonb not null default '{}', -- what they had shared with the reporter at that moment
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now()
);

create table if not exists public.app_admins (email text primary key check (email = lower(email)));

alter table public.blocks enable row level security;
alter table public.reports enable row level security;    -- no policies: only the functions below write it
alter table public.app_admins enable row level security; -- no policies

drop policy if exists "your block list" on public.blocks;
create policy "your block list" on public.blocks for select to authenticated using (blocker = auth.uid());
drop policy if exists "unblock someone" on public.blocks;
create policy "unblock someone" on public.blocks for delete to authenticated using (blocker = auth.uid());

-- ---------- Helpers (not callable from the app) ----------
create or replace function public.blocked_pair(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a)) $$;

-- Someone you share a tree or calendar with, or who has invited you.
create or replace function public.connected_to(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target <> auth.uid() and (
    exists (select 1 from public.pact_members a join public.pact_members b on a.pact_id = b.pact_id
            where a.user_id = auth.uid() and b.user_id = target)
    or exists (select 1 from public.pact_invites i where i.email = public.my_email()
            and (i.invited_by = target or exists (select 1 from public.pact_members m where m.pact_id = i.pact_id and m.user_id = target)))
    or exists (select 1 from public.calendar_links l where (l.from_user = auth.uid() and l.to_user = target)
            or (l.from_user = target and (l.to_user = auth.uid() or l.to_email = public.my_email())))) $$;

create or replace function public.file_report(target uuid, why text, more text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.reports (reporter, reported, reported_email, reason, details, shared)
  with trees as (
    select p.id, p.name from public.pacts p
    where exists (select 1 from public.pact_members m where m.pact_id = p.id and m.user_id = target)
      and (public.in_pact(p.id) or public.invited_to(p.id))
  )
  select auth.uid(), pr.id, pr.email, why, left(coalesce(more, ''), 1000), jsonb_build_object(
    'name', pr.name,
    'trees', (select coalesce(jsonb_agg(jsonb_build_object('tree', t.name,
                'tasks', (select coalesce(jsonb_agg(k.title), '[]'::jsonb) from public.pact_tasks k where k.pact_id = t.id))), '[]'::jsonb)
              from trees t),
    'notes', (select coalesce(jsonb_agg(d.note), '[]'::jsonb) from (
                select note from public.pact_days where user_id = target and note <> '' and pact_id in (select id from trees) order by day desc limit 20) d),
    'five', (select coalesce(jsonb_agg(to_jsonb(f.things)), '[]'::jsonb) from (
                select things from public.pact_five where user_id = target and pact_id in (select id from trees where public.in_pact(id)) order by day desc limit 10) f),
    'events', (select coalesce(jsonb_agg(e.title), '[]'::jsonb) from (
                select title from public.shared_events(current_date - 14, current_date + 60) where user_id = target and title <> '' limit 40) e))
  from public.profiles pr where pr.id = target;
end $$;

-- ---------- Actions the app calls ----------
create or replace function public.report_user(p_user uuid, p_reason text, p_details text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not coalesce(public.connected_to(p_user), false) then raise exception 'You can only report someone who shares with you or invited you.'; end if;
  if p_reason is null or p_reason not in ('harassment', 'inappropriate', 'spam', 'other') then raise exception 'Choose a reason.'; end if;
  if (select count(*) from public.reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That is a lot of reports for one day. Try again tomorrow.';
  end if;
  perform public.file_report(p_user, p_reason, p_details);
end $$;

-- Blocking ends everything shared between you, stops new invites both ways, and tells the app's owner.
-- A tree you share: they are removed from it. In a bigger group that someone else started, you leave.
create or replace function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  their_email text;
  p uuid;
  gone uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.blocks where blocker = me and blocked = p_user) then return; end if;
  if not coalesce(public.connected_to(p_user), false) then raise exception 'You can only block someone who shares with you or invited you.'; end if;
  select email into their_email from public.profiles where id = p_user;

  if not exists (select 1 from public.reports where reporter = me and reported = p_user and created_at > now() - interval '10 minutes') then
    perform public.file_report(p_user, 'blocked', '');
  end if;
  insert into public.blocks (blocker, blocked, name) select me, id, name from public.profiles where id = p_user;

  delete from public.calendar_links
  where (from_user = me and (to_user = p_user or to_email = their_email))
     or (from_user = p_user and (to_user = me or to_email = public.my_email()));
  delete from public.pact_invites i
  where (i.email = public.my_email() and (i.invited_by = p_user or exists (select 1 from public.pact_members m where m.pact_id = i.pact_id and m.user_id = p_user)))
     or (i.email = their_email and (i.invited_by = me or exists (select 1 from public.pact_members m where m.pact_id = i.pact_id and m.user_id = me)));

  for p in select a.pact_id from public.pact_members a join public.pact_members b on a.pact_id = b.pact_id
           where a.user_id = me and b.user_id = p_user loop
    gone := case when (select count(*) from public.pact_members where pact_id = p) <= 2
                   or exists (select 1 from public.pacts where id = p and created_by = me) then p_user else me end;
    delete from public.pact_task_ticks where pact_id = p and user_id = gone;
    delete from public.pact_tasks where pact_id = p and owner_id = gone;
    delete from public.pact_days where pact_id = p and user_id = gone;
    delete from public.pact_members where pact_id = p and user_id = gone; -- their five things go too
    delete from public.pact_invites where pact_id = p and invited_by = gone;
    -- so that account being deleted later doesn't take your tree with it
    if gone = p_user then update public.pacts set created_by = me where id = p and created_by = p_user; end if;
  end loop;
end $$;

-- How many reports are waiting, for the people in app_admins (0 for everyone else).
create or replace function public.reports_waiting() returns int
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.app_admins where email = public.my_email())
              then (select count(*)::int from public.reports where status = 'open') else 0 end $$;

-- ---------- No new contact once blocked ----------
create or replace function public.refuse_blocked_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.pact_members m where m.pact_id = new.pact_id and public.blocked_pair(m.user_id, new.user_id)) then
    raise exception 'You can’t join this tree.';
  end if;
  return new;
end $$;
drop trigger if exists no_blocked_members on public.pact_members;
create trigger no_blocked_members before insert on public.pact_members for each row execute function public.refuse_blocked_member();

create or replace function public.refuse_blocked_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles pr join public.pact_members m on m.pact_id = new.pact_id
             where pr.email = new.email and public.blocked_pair(m.user_id, pr.id)) then
    raise exception 'You can’t invite this address.';
  end if;
  return new;
end $$;
drop trigger if exists no_blocked_invites on public.pact_invites;
create trigger no_blocked_invites before insert on public.pact_invites for each row execute function public.refuse_blocked_invite();

create or replace function public.refuse_blocked_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles pr where pr.email = new.to_email and public.blocked_pair(new.from_user, pr.id)) then
    raise exception 'You can’t invite this address.';
  end if;
  return new;
end $$;
drop trigger if exists no_blocked_links on public.calendar_links;
create trigger no_blocked_links before insert on public.calendar_links for each row execute function public.refuse_blocked_link();

revoke execute on function public.blocked_pair(uuid, uuid), public.connected_to(uuid), public.file_report(uuid, text, text),
  public.refuse_blocked_member(), public.refuse_blocked_invite(), public.refuse_blocked_link() from public, anon, authenticated;
revoke execute on function public.report_user(uuid, text, text), public.block_user(uuid), public.reports_waiting() from public, anon;
grant execute on function public.report_user(uuid, text, text), public.block_user(uuid), public.reports_waiting() to authenticated;
