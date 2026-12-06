-- ===========================================================================
--   STAGING DEMO DATA — NEVER RUN ON PRODUCTION
-- ===========================================================================
-- Fills the portal for the client with slug 'test-msp' with 30 days of made-up
-- campaign stats and 4 made-up meetings, so /portal can be checked on staging.
-- Every company and contact name below is invented.
--
-- Paste into the SQL Editor of the STAGING project (role: postgres) after
-- supabase/migrations/001_client_portal.sql. It refuses to run unless a client
-- with slug 'test-msp' exists, and only ever touches that client's rows:
--   - stats: upserted for the last 30 UTC days (re-running overwrites them);
--   - meetings: only rows whose source_id starts with 'demo-' are replaced.
-- Safe to run more than once.
--
-- Create the test client first if needed:
--   insert into public.clients (slug, name) values ('test-msp', 'Test MSP Ltd');
--
-- Shape of the data (weekdays only; weekends send nothing):
--   sent 25-30 per weekday, about 5% replies, a few positive replies,
--   exactly 4 meetings booked, about 1% bounces, exactly 2 opt-outs.
-- ===========================================================================

begin;

do $$
declare
  cid uuid;
begin
  select id into cid from public.clients where slug = 'test-msp';
  if cid is null then
    raise exception 'No client with slug test-msp. This script is for staging only; see the header for how to create the test client.';
  end if;

  with days as (
    select (now() at time zone 'utc')::date - i as day, i
    from generate_series(0, 29) as i
  ),
  weekdays as (
    -- w numbers the weekdays 1..n, most recent first, so the pattern is stable whatever today is.
    select day, i, row_number() over (order by i) as w
    from days
    where extract(isodow from day) < 6
  ),
  stats as (
    select
      d.day,
      coalesce(25 + (wd.w * 7) % 6, 0)                                        as sent,
      case when wd.w is null then 0 when wd.w % 3 = 0 then 2 else 1 end        as replies,
      case when wd.w in (2, 6, 9, 14, 19) then 1 else 0 end                    as positive_replies,
      case when wd.w in (2, 9, 14, 19) then 1 else 0 end                       as meetings_booked,
      case when wd.w % 4 = 0 then 1 else 0 end                                 as bounces,
      case when wd.w in (5, 16) then 1 else 0 end                              as opt_outs
    from days d
    left join weekdays wd on wd.day = d.day
  )
  insert into public.campaign_stats_daily
    (client_id, day, sent, delivered, replies, positive_replies, meetings_booked, bounces, opt_outs, synced_at)
  select cid, day, sent, greatest(sent - bounces, 0), replies, positive_replies, meetings_booked, bounces, opt_outs,
         now() - interval '3 hours'
  from stats
  on conflict (client_id, day) do update set
    sent             = excluded.sent,
    delivered        = excluded.delivered,
    replies          = excluded.replies,
    positive_replies = excluded.positive_replies,
    meetings_booked  = excluded.meetings_booked,
    bounces          = excluded.bounces,
    opt_outs         = excluded.opt_outs,
    synced_at        = excluded.synced_at;

  delete from public.client_meetings where client_id = cid and source_id like 'demo-%';

  insert into public.client_meetings (client_id, source_id, company, contact_name, meeting_at, status) values
    (cid, 'demo-1', 'Harbourview Accountants',   'Priya Natarajan', date_trunc('day', now()) + interval '2 days 10 hours',            'booked'),
    (cid, 'demo-2', 'Brightwell Logistics',      'Tom Ashby',       date_trunc('day', now()) + interval '6 days 14 hours 30 minutes', 'booked'),
    (cid, 'demo-3', 'Ellison & Reed Solicitors', 'Megan Lowe',      date_trunc('day', now()) - interval '5 days' + interval '11 hours', 'held'),
    (cid, 'demo-4', 'Carver Street Dental',      'Daniel Okafor',   date_trunc('day', now()) - interval '12 days' + interval '15 hours', 'held');

  raise notice 'Demo data written for client test-msp (%).', cid;
end $$;

commit;

-- Check what was written:
-- select sum(sent) sent, sum(replies) replies, sum(positive_replies) positive, sum(meetings_booked) meetings,
--        sum(bounces) bounces, sum(opt_outs) opt_outs
-- from public.campaign_stats_daily
-- where client_id = (select id from public.clients where slug = 'test-msp')
--   and day > (now() at time zone 'utc')::date - 30;
