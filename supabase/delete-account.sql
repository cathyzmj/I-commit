-- I Commit! database: "Delete account" in the app.
-- Run it once in Supabase → SQL Editor → New query → paste → Run (after schema.sql). Safe to run again.
--
-- delete_my_account() deletes the signed-in person from Supabase's own user list. Everything of
-- theirs goes with it, because every table points back at the profile with "on delete cascade":
-- profile, events, ticks, Five Things, focus sessions, puzzle, academics, projects, calendar links,
-- invites they sent, and the pacts (trees) they started, along with the buddies' ticks in those pacts.
-- Pacts someone else started stay; only this person's membership and entries leave them.

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
