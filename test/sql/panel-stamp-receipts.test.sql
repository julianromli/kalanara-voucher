-- Local contract test for migration 043 (panel_stamp_receipts + panel_add_stamps).
-- Runs against a throwaway local Postgres that has migrations 001-043 applied
-- (see scripts/test-panel-migration-local.sh). Never point this at production.
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO public.services (id, name, duration, price, category)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'Panel Test Massage', 60, 100000, 'MASSAGE'),
  ('22222222-2222-2222-2222-222222222222', 'Panel Test Inactive', 60, 100000, 'MASSAGE');
UPDATE public.services SET is_active = false WHERE id = '22222222-2222-2222-2222-222222222222';

INSERT INTO public.members (id, name, phone, birth_date, source)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Member Uji', '6281200000001', '1990-01-01', 'cashier'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Member Lain', '6281200000002', '1991-02-02', 'cashier');

-- 1. Only service_role may call the function or touch the table.
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anon', 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)', 'EXECUTE'), 'anon can execute';
  ASSERT NOT has_function_privilege('authenticated', 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)', 'EXECUTE'), 'authenticated can execute';
  ASSERT has_function_privilege('service_role', 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)', 'EXECUTE'), 'service_role cannot execute';
  ASSERT NOT has_table_privilege('anon', 'public.panel_stamp_receipts', 'SELECT'), 'anon can read receipts';
  ASSERT NOT has_table_privilege('authenticated', 'public.panel_stamp_receipts', 'SELECT'), 'authenticated can read receipts';
  ASSERT NOT has_table_privilege('anon', 'public.panel_stamp_receipts', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'), 'anon can write receipts';
  ASSERT NOT has_table_privilege('authenticated', 'public.panel_stamp_receipts', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'), 'authenticated can write receipts';
  ASSERT NOT has_table_privilege('public', 'public.panel_stamp_receipts', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'), 'PUBLIC has receipt privileges';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.panel_stamp_receipts'::regclass), 'RLS off';
  ASSERT (SELECT NOT prosecdef FROM pg_proc WHERE oid = 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)'::regprocedure), 'not SECURITY INVOKER';
  ASSERT (SELECT proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.panel_add_stamps(uuid, uuid, uuid, integer, text)'::regprocedure), 'search_path not empty';
END $$;

SET LOCAL ROLE service_role;

-- 2. A receipt worth 3 stamps adds 3 stamps in one call, same day, no confirm prompt.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 3, 'nota-1');
  ASSERT r->>'status' = 'ok', 'status ' || r::text;
  ASSERT (r->>'added')::int = 3, 'added ' || r::text;
  ASSERT (r->>'count')::int = 3, 'count ' || r::text;
  ASSERT jsonb_array_length(r->'stamp_ids') = 3, 'stamp_ids ' || r::text;
  ASSERT (r->>'replayed')::boolean = false, 'replayed ' || r::text;
  ASSERT (SELECT count(*) FROM public.member_stamps WHERE member_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND voided_at IS NULL) = 3, 'open stamps';
  ASSERT (SELECT count(*) FROM public.member_stamps WHERE created_by = 'cccccccc-cccc-cccc-cccc-cccccccccccc') = 3, 'actor not recorded';
END $$;

-- 3. Replaying the same receipt key returns the stored result and adds nothing.
DO $$
DECLARE first jsonb; again jsonb;
BEGIN
  SELECT result INTO first FROM public.panel_stamp_receipts WHERE receipt_key = 'nota-1';
  again := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 3, 'nota-1');
  ASSERT again->>'status' = 'ok', 'replay status ' || again::text;
  ASSERT (again->>'replayed')::boolean, 'replay flag ' || again::text;
  ASSERT again->'stamp_ids' = first->'stamp_ids', 'replay stamp ids differ';
  ASSERT (SELECT count(*) FROM public.member_stamps WHERE member_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') = 3, 'replay added stamps';
END $$;

-- 4. The same receipt key for another member is a conflict, not a stamp.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, 'nota-1');
  ASSERT r->>'status' = 'receipt_conflict', 'conflict ' || r::text;
  ASSERT (SELECT count(*) FROM public.member_stamps WHERE member_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') = 0, 'conflict stamped';
END $$;

-- 5. Crossing milestone 5 reports the opened reward.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 5, 'nota-2');
  ASSERT (r->>'count')::int = 8, 'count after nota-2 ' || r::text;
  ASSERT r->'opened_rewards' ? 'Totok gratis', 'opened reward ' || r::text;
END $$;

-- 6. An inactive service adds nothing and stores no receipt, so a retry can succeed.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 2, 'nota-3');
  ASSERT r->>'status' = 'invalid_service', 'invalid service ' || r::text;
  ASSERT NOT EXISTS (SELECT 1 FROM public.panel_stamp_receipts WHERE receipt_key = 'nota-3'), 'receipt stored for invalid service';
  ASSERT (SELECT count(*) FROM public.member_stamps WHERE member_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') = 8, 'invalid service stamped';
END $$;

-- 7. Unknown member and bad input are rejected without stamping.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('dddddddd-dddd-dddd-dddd-dddddddddddd', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, 'nota-4');
  ASSERT r->>'status' = 'not_found', 'unknown member ' || r::text;
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 0, 'nota-5');
  ASSERT r->>'status' = 'invalid', 'zero count ' || r::text;
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 31, 'nota-5');
  ASSERT r->>'status' = 'invalid', 'count 31 ' || r::text;
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, '   ');
  ASSERT r->>'status' = 'invalid', 'blank key ' || r::text;
END $$;

-- 8. The 30-stamp cap stops the loop and is stored on the receipt.
DO $$
DECLARE r jsonb;
BEGIN
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 30, 'nota-6');
  ASSERT (r->>'added')::int = 22, 'capped added ' || r::text;
  ASSERT (r->>'capped')::boolean, 'capped flag ' || r::text;
  ASSERT (r->>'count')::int = 30, 'capped count ' || r::text;
  r := public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, 'nota-7');
  ASSERT (r->>'added')::int = 0 AND (r->>'capped')::boolean, 'full card ' || r::text;
  ASSERT jsonb_array_length(r->'stamp_ids') = 0, 'full card stamp ids ' || r::text;
END $$;

-- 9. A receipt's stamps can be voided with the existing void function.
DO $$
DECLARE ids jsonb; r jsonb;
BEGIN
  SELECT stamp_ids INTO ids FROM (SELECT to_jsonb(stamp_ids) AS stamp_ids FROM public.panel_stamp_receipts WHERE receipt_key = 'nota-6') s;
  r := public.member_void_stamp((ids->>21)::uuid, 'cccccccc-cccc-cccc-cccc-cccccccccccc');
  ASSERT r->>'status' = 'ok', 'void ' || r::text;
END $$;

RESET ROLE;

-- 10. anon cannot call the function at all.
DO $$
BEGIN
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.panel_add_stamps('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 1, 'nota-anon');
    RAISE EXCEPTION 'anon call succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RESET ROLE;
END $$;

ROLLBACK;

\echo 'panel-stamp-receipts: all assertions passed'
