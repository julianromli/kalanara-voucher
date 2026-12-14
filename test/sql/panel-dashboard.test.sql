-- Local contract test for migration 044 (panel_member_dashboard + service check
-- in panel_add_stamps). Runs against a throwaway local Postgres with every
-- migration applied (see scripts/test-panel-migration-local.sh).
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO public.services (id, name, duration, price, category)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'Dash Test Massage', 60, 100000, 'MASSAGE'),
  ('22222222-2222-2222-2222-222222222222', 'Dash Test Inactive', 60, 100000, 'MASSAGE');
UPDATE public.services SET is_active = false WHERE id = '22222222-2222-2222-2222-222222222222';

INSERT INTO public.members (id, name, phone, birth_date, source)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Dash A', '6281200000011', '1990-01-01', 'cashier'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Dash B', '6281200000012', '1991-02-02', 'cashier');
-- Joined yesterday (Jakarta) and "tomorrow" (bad clock): neither is today.
INSERT INTO public.members (id, name, phone, birth_date, source, created_at)
VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Dash Yesterday', '6281200000013', '1992-03-03', 'cashier',
   (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta') - interval '1 minute'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'Dash Future', '6281200000014', '1993-04-04', 'cashier',
   now() + interval '2 days');

-- 1. Only service_role may call the dashboard; it runs as the caller.
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anon', 'public.panel_member_dashboard(integer, integer, integer)', 'EXECUTE'), 'anon can execute';
  ASSERT NOT has_function_privilege('authenticated', 'public.panel_member_dashboard(integer, integer, integer)', 'EXECUTE'), 'authenticated can execute';
  ASSERT has_function_privilege('service_role', 'public.panel_member_dashboard(integer, integer, integer)', 'EXECUTE'), 'service_role cannot execute';
  ASSERT (SELECT NOT prosecdef FROM pg_proc WHERE oid = 'public.panel_member_dashboard(integer, integer, integer)'::regprocedure), 'not SECURITY INVOKER';
  ASSERT (SELECT proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.panel_member_dashboard(integer, integer, integer)'::regprocedure), 'search_path not empty';
  ASSERT NOT has_function_privilege('anon', 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)', 'EXECUTE'), 'anon can execute panel_add_stamps';
  ASSERT has_function_privilege('service_role', 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)', 'EXECUTE'), 'service_role lost panel_add_stamps';
END $$;

SET LOCAL ROLE service_role;

-- 2. A capped member with an inactive service gets invalid_service and the
--    receipt key is not consumed.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 30, 'dash-cap-1');
  ASSERT (r->>'count')::int = 30, 'not capped ' || r::text;
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 1, 'dash-cap-2');
  ASSERT r->>'status' = 'invalid_service', 'capped + inactive service ' || r::text;
  ASSERT NOT EXISTS (SELECT 1 FROM public.panel_stamp_receipts WHERE receipt_key = 'dash-cap-2'), 'receipt key consumed';
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 1, 'dash-cap-2');
  ASSERT r->>'status' = 'ok' AND (r->>'capped')::boolean, 'retry with a valid service ' || r::text;
  -- A stored receipt still replays even if its service is switched off later.
  UPDATE public.services SET is_active = false WHERE id = '11111111-1111-1111-1111-111111111111';
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 1, 'dash-cap-2');
  ASSERT (r->>'replayed')::boolean, 'stored receipt no longer replays ' || r::text;
  UPDATE public.services SET is_active = true WHERE id = '11111111-1111-1111-1111-111111111111';
END $$;

RESET ROLE;

-- Future-dated rows (bad clock or manual fix) must not count as today.
INSERT INTO public.member_stamps (member_id, cycle_start, visit_date, service_id, service_name, created_by, created_at)
SELECT id, cycle_start, (now() AT TIME ZONE 'Asia/Jakarta')::date + 2, '11111111-1111-1111-1111-111111111111', 'Dash Test Massage',
       'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', now() + interval '2 days'
FROM public.members WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
INSERT INTO public.member_reward_claims (member_id, cycle_start, milestone, reward_name, claimed_by, claimed_at)
SELECT id, cycle_start, 5, 'Today', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', now()
FROM public.members WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
INSERT INTO public.member_reward_claims (member_id, cycle_start, milestone, reward_name, claimed_by, claimed_at)
SELECT id, cycle_start, 10, 'Future', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', now() + interval '2 days'
FROM public.members WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

SET LOCAL ROLE service_role;

-- 3. One call returns levels, follow-up and today, with today bounded by
--    Jakarta midnight on both sides.
DO $$
DECLARE d jsonb; tier_sum int;
BEGIN
  d := public.panel_member_dashboard(8, 5, 20);
  ASSERT (d->'levels'->>'total')::int = 4, 'total ' || (d->'levels')::text;
  SELECT sum(value::int) INTO tier_sum FROM jsonb_each_text(d->'levels'->'by_tier');
  ASSERT tier_sum = 4, 'tiers do not add up ' || (d->'levels')::text;
  ASSERT (d->'levels'->'by_tier'->>'0')::int = 3, 'tier 0 ' || (d->'levels')::text;
  ASSERT jsonb_typeof(d->'follow_up') = 'array', 'follow_up ' || (d->'follow_up')::text;
  ASSERT (d->'today'->>'stamps')::int = 30, 'stamps today ' || (d->'today')::text;
  ASSERT (d->'today'->>'claims')::int = 1, 'claims today ' || (d->'today')::text;
  ASSERT (d->'today'->>'new_members')::int = 2, 'new members today ' || (d->'today')::text;
  ASSERT jsonb_array_length(d->'today'->'new_member_list') = 2, 'new member list ' || (d->'today')::text;
  ASSERT NOT (d->'today'->'new_member_list') @> '[{"name": "Dash Future"}]', 'future member listed';
  d := public.panel_member_dashboard(8, 5, 1);
  ASSERT jsonb_array_length(d->'today'->'new_member_list') = 1, 'new member limit ignored';
END $$;

RESET ROLE;

ROLLBACK;

\echo 'panel-dashboard: all assertions passed'
