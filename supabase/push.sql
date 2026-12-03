-- I Commit! database: notifications from your tree buddy ("From Sam: Hey! I just finished the five things").
-- Run it once in Supabase → SQL Editor → New query → paste → Run, after schema.sql. Safe to run again.
--
-- Who can see what:
--   • a phone's notification address (token): nobody reads the table directly; the functions below
--     register your own phone, and hand the server your buddies' addresses only when you send a nudge
--   • nudges sent: the sender, for the rate limit

create table if not exists public.push_devices (
  token text primary key check (char_length(token) between 32 and 200),
  user_id uuid not null references public.profiles on delete cascade,
  platform text not null default 'ios' check (platform in ('ios', 'mac')),
  env text not null default 'production' check (env in ('production', 'sandbox')),
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_by_user on public.push_devices (user_id);
alter table public.push_devices enable row level security; -- no policies: only the functions below touch it

create table if not exists public.nudges (
  id bigint generated always as identity primary key,
  pact_id uuid not null references public.pacts on delete cascade,
  from_id uuid not null references public.profiles on delete cascade default auth.uid(),
  kind text not null check (kind in ('nudge', 'five')),
  sent_at timestamptz not null default now()
);
create index if not exists nudges_by_sender on public.nudges (from_id, pact_id, sent_at desc);
alter table public.nudges enable row level security;
drop policy if exists "nudges: own" on public.nudges;
create policy "nudges: own" on public.nudges for select using (from_id = auth.uid());

-- This phone belongs to whoever is signed in on it now.
create or replace function public.push_register(p_token text, p_env text, p_platform text default 'ios') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.push_devices (token, user_id, platform, env, updated_at)
  values (p_token, auth.uid(), coalesce(p_platform, 'ios'), coalesce(p_env, 'production'), now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, env = excluded.env, updated_at = now();
end $$;

-- Signing out: this phone stops getting your nudges.
create or replace function public.push_unregister(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_devices where token = p_token and user_id = auth.uid() $$;

-- Sends a nudge: records it and returns where to deliver it (your buddies' phones) and your name.
-- 'nudge' (the button): once every 10 minutes. 'five' (you finished your five things): once a day.
create or replace function public.push_nudge(p_pact uuid, p_kind text)
returns table (token text, env text, platform text, sender text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.in_pact(p_pact) then raise exception 'Not in this tree'; end if;
  if p_kind not in ('nudge', 'five') then raise exception 'Unknown nudge'; end if;
  if p_kind = 'nudge' and exists (select 1 from public.nudges n where n.from_id = auth.uid() and n.pact_id = p_pact
      and n.kind = 'nudge' and n.sent_at > now() - interval '10 minutes') then
    raise exception 'You nudged a few minutes ago. Give them a moment.';
  end if;
  if p_kind = 'five' and exists (select 1 from public.nudges n where n.from_id = auth.uid() and n.pact_id = p_pact
      and n.kind = 'five' and n.sent_at > now() - interval '20 hours') then
    return; -- already told them today
  end if;
  insert into public.nudges (pact_id, from_id, kind) values (p_pact, auth.uid(), p_kind);
  return query
    select d.token, d.env, d.platform, (select pr.name from public.profiles pr where pr.id = auth.uid())
    from public.pact_members m join public.push_devices d on d.user_id = m.user_id
    where m.pact_id = p_pact and m.user_id <> auth.uid() and d.updated_at > now() - interval '60 days';
end $$;

revoke all on function public.push_register(text, text, text) from public, anon;
revoke all on function public.push_unregister(text) from public, anon;
revoke all on function public.push_nudge(uuid, text) from public, anon;
grant execute on function public.push_register(text, text, text) to authenticated;
grant execute on function public.push_unregister(text) to authenticated;
grant execute on function public.push_nudge(uuid, text) to authenticated;
