-- Contract test for migration 050 (membership structure).
-- Runs against a throwaway Postgres with migrations up to 050 applied
-- (see scripts/). Never point this at production.
\set ON_ERROR_STOP on

BEGIN;

-- Fixed test ids: pg_temp.id(1) and so on.
CREATE FUNCTION pg_temp.id(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$$ SELECT ('05000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date $$;
CREATE FUNCTION pg_temp.months_ago(n integer) RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (pg_temp.today() - make_interval(months => n))::date $$;

-- Runs a statement and asserts that it fails with this SQLSTATE (and message).
CREATE FUNCTION pg_temp.fails(stmt text, state text, msg text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    ASSERT SQLSTATE = state, format('%s: expected %s, got %s %s', stmt, state, SQLSTATE, SQLERRM);
    ASSERT msg IS NULL OR SQLERRM = msg, format('%s: expected %s, got %s', stmt, msg, SQLERRM);
    RETURN;
  END;
  RAISE EXCEPTION 'statement succeeded: %', stmt;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO service_role;

-- 1. Access, comments and foreign key indexes.
DO $$
DECLARE t text; f regprocedure; c record;
BEGIN
  FOREACH t IN ARRAY ARRAY['member_tiers', 'followup_stages', 'member_periods', 'member_visits', 'member_claim_voids', 'member_status'] LOOP
    ASSERT NOT has_table_privilege('anon', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE'), t || ': anon access';
    ASSERT NOT has_table_privilege('authenticated', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE'), t || ': authenticated access';
    ASSERT NOT has_table_privilege('public', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE'), t || ': PUBLIC access';
    ASSERT has_table_privilege('service_role', 'public.' || t, 'SELECT'), t || ': no service_role access';
    ASSERT obj_description(('public.' || t)::regclass, 'pg_class') IS NOT NULL, t || ': no comment';
    IF t <> 'member_status' THEN
      ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass), t || ': RLS off';
    END IF;
  END LOOP;
  ASSERT (SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class WHERE oid = 'public.member_status'::regclass), 'view is not security_invoker';
  ASSERT to_regclass('public.member_followup_due') IS NULL, 'member_followup_due still exists';

  FOR f IN
    SELECT oid::regprocedure FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname IN (
      'members_check_birth_date', 'members_link_customer', 'member_resolve_service_id', 'member_fill_service_id',
      'member_sync_periods', 'member_fit_period_ends', 'member_ensure_period', 'member_fill_period',
      'members_sync_periods', 'member_stamps_recompute_periods', 'member_periods_sync_member',
      'member_ensure_visit', 'member_stamps_fill_visit', 'member_stamps_tidy_visit',
      'panel_stamp_receipts_link_visit', 'member_stamp_audit_mark_visit', 'list_panel_receipts',
      'member_reward_claims_record_void', 'member_claim_reward_for_service',
      'member_redeem_birthday_for_service', 'member_nightly_maintenance')
  LOOP
    ASSERT NOT has_function_privilege('anon', f, 'EXECUTE'), f || ': anon can execute';
    ASSERT NOT has_function_privilege('authenticated', f, 'EXECUTE'), f || ': authenticated can execute';
    ASSERT has_function_privilege('service_role', f, 'EXECUTE'), f || ': service_role cannot execute';
    ASSERT (SELECT NOT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = f), f || ': security settings';
  END LOOP;

  ASSERT (SELECT count(*) FROM pg_proc WHERE proname IN ('member_tier_from_stamps', 'member_followup_stage') AND provolatile = 's') = 2, 'volatility';
  ASSERT NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
      AND (prosrc ~ '5, 10, 15, 20, 25, 30' OR prosrc ~ '''day30''' OR (proname ~ 'member' AND prosrc ~ 'public\.admins'))
  ), 'fixed list or admins join left in a function';

  -- Every foreign key on the membership tables restricts and has an index.
  FOR c IN
    SELECT con.conname, con.conrelid, con.conkey[1] AS col, con.confdeltype, con.confrelid::regclass::text AS target,
           con.conrelid::regclass::text AS src
    FROM pg_constraint con
    WHERE con.contype = 'f'
      AND (con.conrelid::regclass::text ~ '^(member|panel_stamp)' OR con.conname = 'voucher_delivery_resends_requested_by_fkey')
      AND con.conname NOT IN ('members_signup_qr_id_fkey')
  LOOP
    ASSERT c.confdeltype = 'r' OR c.conname = 'member_periods_member_id_fkey', c.conname || ' does not restrict';
    ASSERT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.col), c.conname || ' has no index';
  END LOOP;

  -- Every *_by column references actors and has the compatibility trigger.
  FOR c IN
    SELECT a.attrelid::regclass::text AS src, a.attname, a.attrelid, a.attnum
    FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid
    WHERE r.relnamespace = 'public'::regnamespace AND r.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
      AND a.atttypid = 'uuid'::regtype AND a.attname LIKE '%\_by'
      AND (r.relname ~ '^(member|panel_stamp)' OR (r.relname = 'voucher_delivery_resends' AND a.attname = 'requested_by'))
  LOOP
    ASSERT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.attrelid AND k.contype = 'f'
      AND k.conkey = ARRAY[c.attnum] AND k.confrelid = 'public.actors'::regclass), c.src || '.' || c.attname || ' has no actor FK';
    ASSERT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.attrelid
      AND g.tgfoid = 'public.register_unknown_actors()'::regprocedure), c.src || ' has no actor trigger';
  END LOOP;

  ASSERT (SELECT count(*) FROM pg_description d JOIN pg_attribute a ON a.attrelid = d.objoid AND a.attnum = d.objsubid
    WHERE d.description LIKE 'DEPRECATED:%' AND a.attrelid::regclass::text ~ '^(member|panel_stamp)') = 6, 'deprecation comments';
END $$;

INSERT INTO auth.users (id, email) VALUES (pg_temp.id(900), 'admin050@example.com');
INSERT INTO public.admins (id, email, name, role) VALUES (pg_temp.id(900), 'admin050@example.com', 'Admin Uji', 'SUPER_ADMIN')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

SET LOCAL ROLE service_role; -- pragma: allowlist secret

UPDATE public.member_rewards SET name = CASE milestone WHEN 5 THEN 'Totok gratis' WHEN 10 THEN 'Treatment gratis' END;
UPDATE public.app_settings SET member_min_age_years = 12;

INSERT INTO public.services (id, name, duration, price, category, is_active) VALUES
  (pg_temp.id(101), 'Uji Pijat Lama', 60, 100000, 'MASSAGE', false),
  (pg_temp.id(102), 'Uji Pijat Aktif', 60, 100000, 'MASSAGE', true),
  (pg_temp.id(103), 'Uji Totok', 90, 100000, 'MASSAGE', true),
  (pg_temp.id(104), 'Uji Nama Baru', 60, 100000, 'MASSAGE', true);

-- 2. Customer link and birth date rules.
DO $$
DECLARE cust uuid; other uuid; r jsonb; qr text;
BEGIN
  cust := public.ensure_customer('081205000001', 'Nama Pembeli', 'buyer@example.com', true);
  INSERT INTO public.members (id, name, phone, birth_date, source, created_by)
  VALUES (pg_temp.id(1), 'Member Satu', '6281205000001', '1990-05-05', 'cashier', pg_temp.id(900));
  ASSERT (SELECT customer_id FROM public.members WHERE id = pg_temp.id(1)) = cust, 'customer not linked';
  ASSERT (SELECT name FROM public.customers WHERE id = cust) = 'Nama Pembeli', 'customer name overwritten';

  r := public.member_update_profile(pg_temp.id(1), 'Member Satu', '6281205000009', '1990-05-05', false, pg_temp.id(900), NULL, NULL);
  ASSERT r->>'status' = 'ok', r::text;
  SELECT customer_id INTO other FROM public.members WHERE id = pg_temp.id(1);
  ASSERT other <> cust AND (SELECT phone FROM public.customers WHERE id = other) = '6281205000009', 'customer not relinked';

  PERFORM pg_temp.fails(format($q$INSERT INTO public.members (name, phone, birth_date, source) VALUES ('X', '6281205000050', %L, 'cashier')$q$, pg_temp.months_ago(144) + 1), '23514', 'member_too_young');
  PERFORM pg_temp.fails($q$INSERT INTO public.members (name, phone, birth_date, source) VALUES ('X', '6281205000050', '1899-12-31', 'cashier')$q$, '23514', 'invalid_birth_date');
  PERFORM pg_temp.fails(format($q$INSERT INTO public.members (name, phone, birth_date, source) VALUES ('X', '6281205000050', %L, 'cashier')$q$, pg_temp.today() + 1), '23514', 'invalid_birth_date');
  PERFORM pg_temp.fails(format($q$SELECT public.member_update_profile(%L, 'Member Satu', '6281205000009', %L, false, NULL, NULL, NULL)$q$, pg_temp.id(1), pg_temp.today() - 100), '23514', 'member_too_young');
  SELECT token INTO qr FROM public.member_regenerate_signup_qr(pg_temp.id(900));
  PERFORM pg_temp.fails(format($q$SELECT public.member_self_signup(%L, 'X', '6281205000050', %L, false)$q$, qr, pg_temp.today() - 100), '23514', 'member_too_young');

  -- Exactly 12 today is allowed. A lower setting admits a younger member,
  -- who stays editable after the setting goes back up.
  INSERT INTO public.members (name, phone, birth_date, source) VALUES ('Tepat', '6281205000051', pg_temp.months_ago(144), 'cashier');
  UPDATE public.app_settings SET member_min_age_years = 5;
  INSERT INTO public.members (id, name, phone, birth_date, source) VALUES (pg_temp.id(50), 'Muda', '6281205000052', pg_temp.months_ago(100), 'cashier');
  UPDATE public.app_settings SET member_min_age_years = 12;
  r := public.member_update_profile(pg_temp.id(50), 'Muda Baru', '6281205000052', pg_temp.months_ago(100), true, pg_temp.id(900), NULL, NULL);
  ASSERT r->>'status' = 'ok', 'legacy row not editable ' || r::text;
  PERFORM public.member_roll_cycle(pg_temp.id(50));

  PERFORM pg_temp.fails($q$INSERT INTO public.members (name, phone, birth_date, source, member_code) VALUES ('X', '6281205000053', '1990-01-01', 'cashier', 'abc123')$q$, '23514');
  PERFORM pg_temp.fails($q$INSERT INTO public.members (name, phone, birth_date, source, member_code) VALUES ('X', '6281205000053', '1990-01-01', 'cashier', 'ABCDEI')$q$, '23514');
END $$;

-- 3. Actors.
DO $$
DECLARE cashier uuid; r jsonb; s jsonb; stamp uuid;
BEGIN
  cashier := public.ensure_panel_actor(pg_temp.id(800), 'Sari Kasir', 'cashier');
  r := public.member_add_stamp(pg_temp.id(1), pg_temp.id(102), cashier, true);
  stamp := (r->>'stamp_id')::uuid;
  s := public.get_member_summary(pg_temp.id(1));
  ASSERT s->'stamps'->0->>'created_by_name' = 'Sari Kasir', 'summary name ' || s::text;

  r := public.member_add_stamp(pg_temp.id(1), pg_temp.id(102), pg_temp.id(801), true);
  ASSERT (SELECT kind FROM public.actors WHERE id = pg_temp.id(801)) = 'external', 'unknown actor not registered';
  PERFORM public.member_void_stamp((r->>'stamp_id')::uuid, pg_temp.id(802));
  ASSERT EXISTS (SELECT 1 FROM public.actors WHERE id = pg_temp.id(802)), 'unknown voider not registered';

  PERFORM public.member_correct_stamp_service(stamp, pg_temp.id(103), 'salah', pg_temp.id(801), 'panel:Budi', 'panel:admin');
  s := public.list_member_stamp_history(pg_temp.id(1));
  ASSERT s->'stamps' @> '[{"created_by_name": "Sari Kasir"}]', 'history name ' || s::text;
  ASSERT s->'stamps' @> '[{"voided_by_name": "Panel kasir"}]', 'voider name ' || s::text;
  ASSERT s->'audit'->0->>'changed_by_name' = 'Budi', 'legacy panel audit name ' || s::text;

  PERFORM pg_temp.fails(format('DELETE FROM public.actors WHERE id = %L', cashier), '23503');
  PERFORM pg_temp.fails(format('UPDATE public.member_stamps SET voided_at = now() WHERE id = %L', stamp), '23514');
END $$;

-- 4. Validation tables.
DO $$
DECLARE r jsonb;
BEGIN
  ASSERT public.member_tier_from_stamps(NULL) = 0 AND public.member_tier_from_stamps(-1) = 0
    AND public.member_tier_from_stamps(9) = 0 AND public.member_tier_from_stamps(10) = 1
    AND public.member_tier_from_stamps(20) = 2 AND public.member_tier_from_stamps(30) = 3, 'tiers';
  ASSERT public.member_followup_stage(NULL) IS NULL AND public.member_followup_stage(29) IS NULL
    AND public.member_followup_stage(30) = 'day30' AND public.member_followup_stage(89) = 'day60'
    AND public.member_followup_stage(90) = 'day90' AND public.member_followup_stage(999) = 'day120', 'stages';
  ASSERT (SELECT benefit_label FROM public.member_tiers WHERE tier = 3) = 'diskon 10%*', 'benefit';

  UPDATE public.member_tiers SET min_stamps = 8 WHERE tier = 1;
  ASSERT public.member_tier_from_stamps(8) = 1, 'tier threshold not read';
  UPDATE public.member_tiers SET min_stamps = 10 WHERE tier = 1;
  INSERT INTO public.followup_stages VALUES ('day150', 150, 'Hari ke-150', 6);
  ASSERT public.member_followup_stage(200) = 'day150', 'stage not read';

  PERFORM pg_temp.fails(format('UPDATE public.members SET base_tier = 9 WHERE id = %L', pg_temp.id(1)), '23503');
  PERFORM pg_temp.fails(format($q$INSERT INTO public.member_followups (member_id, stage, anchor_date, marked_by) VALUES (%L, 'day7', current_date, %L)$q$, pg_temp.id(1), pg_temp.id(900)), '23503');
  PERFORM pg_temp.fails(format($q$INSERT INTO public.member_followups (member_id, stage, anchor_date) VALUES (%L, 'day30', current_date)$q$, pg_temp.id(1)), '23502');
  INSERT INTO public.member_followups (member_id, stage, anchor_date, marked_by) VALUES (pg_temp.id(1), 'day150', current_date, pg_temp.id(900));
  ASSERT (SELECT marked_at FROM public.member_followups WHERE member_id = pg_temp.id(1)) IS NOT NULL, 'marked_at default';

  INSERT INTO public.member_rewards (milestone, name) VALUES (7, 'Bonus');
  ASSERT EXISTS (SELECT 1 FROM public.member_reward_reached_counts() WHERE milestone = 7), 'milestone not read';
  r := public.member_save_rewards(pg_temp.id(900), jsonb_build_array(jsonb_build_object('milestone', 7, 'name', 'Bonus 2',
    'updated_at', (SELECT updated_at FROM public.member_rewards WHERE milestone = 7))));
  ASSERT r->>'status' = 'ok', r::text;
  r := public.member_save_rewards(pg_temp.id(900), '[{"milestone": 8, "name": "x"}]');
  ASSERT r->>'status' = 'invalid', r::text;
  r := public.member_claim_reward(pg_temp.id(1), 8::smallint, 'x', pg_temp.id(900), 'x');
  ASSERT r->>'status' = 'not_reached', r::text;
  PERFORM pg_temp.fails(format($q$INSERT INTO public.member_reward_claims (member_id, cycle_start, milestone, reward_name, claimed_by) VALUES (%L, %L, 8, 'x', %L)$q$, pg_temp.id(1), pg_temp.today(), pg_temp.id(900)), '23503');
  DELETE FROM public.member_rewards WHERE milestone = 7;
END $$;

-- 5. Visits and receipts.
DO $$
DECLARE r jsonb; a uuid[]; b uuid[]; v uuid; w uuid; s1 uuid; s2 uuid; d date := pg_temp.today();
BEGIN
  INSERT INTO public.members (id, name, phone, birth_date, source, created_at, cycle_start)
  VALUES (pg_temp.id(2), 'Member Dua', '6281205000002', (d - interval '30 years')::date, 'cashier',
          now() - interval '60 days', d - 60);

  r := public.panel_add_stamps(pg_temp.id(2), pg_temp.id(102), pg_temp.id(803), 4, 'uji-a');
  SELECT array_agg(x::uuid ORDER BY o) INTO a FROM jsonb_array_elements_text(r->'stamp_ids') WITH ORDINALITY AS t (x, o);
  ASSERT (SELECT count(*) FROM public.member_visits WHERE member_id = pg_temp.id(2)) = 1, 'day visit left behind';
  SELECT id INTO v FROM public.member_visits WHERE receipt_key = 'uji-a' AND source = 'panel' AND visit_date = d AND created_by = pg_temp.id(803);
  ASSERT v IS NOT NULL, 'panel visit missing';
  ASSERT (SELECT array_agg(id ORDER BY visit_position) FROM public.member_stamps WHERE visit_id = v) = a, 'receipt order';

  r := public.panel_add_stamps(pg_temp.id(2), pg_temp.id(102), pg_temp.id(803), 2, 'uji-b');
  SELECT array_agg(x::uuid ORDER BY o) INTO b FROM jsonb_array_elements_text(r->'stamp_ids') WITH ORDINALITY AS t (x, o);
  UPDATE public.member_visits SET created_at = now() - interval '1 hour' WHERE receipt_key = 'uji-a';

  ASSERT (SELECT array_agg(receipt_key) FROM public.list_panel_receipts(pg_temp.id(2), 10)) = ARRAY['uji-b', 'uji-a'], 'receipt list order';
  ASSERT (SELECT count(*) FROM public.list_panel_receipts(pg_temp.id(2), 1)) = 1, 'receipt limit';
  PERFORM public.member_void_stamp(a[4], pg_temp.id(803));
  ASSERT (SELECT stamp_ids FROM public.list_panel_receipts(pg_temp.id(2), 10) WHERE receipt_key = 'uji-a') = a, 'voided stamp dropped';
  ASSERT (SELECT stamp_ids FROM public.panel_stamp_receipts WHERE receipt_key = 'uji-a') = a, 'legacy array';

  -- A corrected receipt stamp stays with its receipt.
  r := public.member_correct_stamp_date(b[1], d - 1, true, 'salah', pg_temp.id(900), NULL, NULL);
  ASSERT r->>'status' = 'ok', r::text;
  ASSERT (SELECT stamp_ids FROM public.list_panel_receipts(pg_temp.id(2), 10) WHERE receipt_key = 'uji-b') = b, 'receipt lost a stamp';
  ASSERT (SELECT visit_date FROM public.member_visits WHERE receipt_key = 'uji-b') = d - 1, 'receipt visit date';

  -- A stamp attached through visit_id shows up in the legacy array.
  INSERT INTO public.member_stamps (member_id, cycle_start, visit_id, service_name, created_by)
  VALUES (pg_temp.id(2), d - 60, v, 'Uji', pg_temp.id(803)) RETURNING id INTO s1;
  ASSERT (SELECT stamp_ids[5] FROM public.panel_stamp_receipts WHERE receipt_key = 'uji-a') = s1, 'legacy array not synced';

  -- Day visits.
  s1 := (public.member_add_stamp(pg_temp.id(2), pg_temp.id(102), pg_temp.id(900), true)->>'stamp_id')::uuid;
  s2 := (public.member_add_stamp(pg_temp.id(2), pg_temp.id(102), pg_temp.id(900), true)->>'stamp_id')::uuid;
  SELECT visit_id INTO w FROM public.member_stamps WHERE id = s1;
  ASSERT w = (SELECT visit_id FROM public.member_stamps WHERE id = s2), 'same day split';
  ASSERT (SELECT source FROM public.member_visits WHERE id = w) = 'admin', 'admin source';
  ASSERT (SELECT visit_position FROM public.member_stamps WHERE id = s2) = 2, 'position';

  r := public.member_correct_stamp_date(s1, d - 5, false, 'salah', pg_temp.id(900), NULL, NULL);
  ASSERT r->>'status' = 'ok', r::text;
  ASSERT (SELECT visit.visit_date = d - 5 AND visit.source = 'correction' FROM public.member_stamps st JOIN public.member_visits visit ON visit.id = st.visit_id WHERE st.id = s1), 'stamp not moved';
  PERFORM public.member_correct_stamp_date(s2, d - 5, true, 'salah', pg_temp.id(900), NULL, NULL);
  ASSERT (SELECT count(DISTINCT visit_id) FROM public.member_stamps WHERE id IN (s1, s2)) = 1, 'moved stamps split';
  ASSERT NOT EXISTS (SELECT 1 FROM public.member_visits WHERE id = w), 'empty visit kept';

  r := public.member_add_past_stamp(pg_temp.id(2), pg_temp.id(102), d - 10, false, 'lupa', pg_temp.id(900), NULL, NULL);
  ASSERT r->>'status' = 'ok', r::text;
  ASSERT (SELECT source FROM public.member_visits WHERE member_id = pg_temp.id(2) AND visit_date = d - 10) = 'correction', 'past stamp source';

  -- Several rows in one statement.
  INSERT INTO public.member_stamps (member_id, cycle_start, visit_date, service_name, created_by)
  SELECT pg_temp.id(2), d - 60, d - 20, 'Uji', pg_temp.id(900) FROM generate_series(1, 3);
  ASSERT (SELECT array_agg(visit_position ORDER BY visit_position) FROM public.member_stamps WHERE member_id = pg_temp.id(2) AND visit_date = d - 20) = ARRAY[1, 2, 3], 'bulk positions';

  PERFORM pg_temp.fails(format($q$INSERT INTO public.member_stamps (member_id, cycle_start, visit_id, service_name, created_by) VALUES (%L, %L, %L, 'x', %L)$q$, pg_temp.id(1), d, v, pg_temp.id(900)), '23514', 'member_visit_mismatch');
  PERFORM pg_temp.fails(format($q$INSERT INTO public.panel_stamp_receipts (receipt_key, member_id, service_id, requested_count, result, created_by) VALUES ('uji-x', %L, %L, 1, '{}', %L)$q$, pg_temp.id(2), pg_temp.id(199), pg_temp.id(900)), '23503');

  -- A receipt on a full card has an empty list.
  PERFORM public.panel_add_stamps(pg_temp.id(2), pg_temp.id(102), pg_temp.id(803), 30, 'uji-c');
  PERFORM public.panel_add_stamps(pg_temp.id(2), pg_temp.id(102), pg_temp.id(803), 1, 'uji-d');
  ASSERT (SELECT stamp_ids FROM public.list_panel_receipts(pg_temp.id(2), 10) WHERE receipt_key = 'uji-d') = '{}', 'empty receipt';
END $$;

-- 6. Service resolution, wrappers and undone claims.
DO $$
DECLARE r jsonb; c uuid; m uuid := pg_temp.id(2);
BEGIN
  INSERT INTO public.member_stamps (member_id, cycle_start, visit_date, service_id, service_name, created_by)
  VALUES (pg_temp.id(1), pg_temp.today(), pg_temp.today(), pg_temp.id(104), 'Uji Nama Lama', pg_temp.id(900));

  ASSERT public.member_resolve_service_id(' Uji Totok ') = pg_temp.id(103), 'exact';
  ASSERT public.member_resolve_service_id('Flash Sale 12.12 · uji totok (90 menit)') = pg_temp.id(103), 'key';
  ASSERT public.member_resolve_service_id('Uji Nama Lama') = pg_temp.id(104), 'history';
  ASSERT public.member_resolve_service_id('Flash Sale 11.11 · Uji Nama Lama') = pg_temp.id(104), 'history key';
  ASSERT public.member_resolve_service_id('Tidak Ada') IS NULL AND public.member_resolve_service_id(NULL) IS NULL, 'unknown';

  INSERT INTO public.services (id, name, duration, price, category, is_active) VALUES
    (pg_temp.id(105), 'Flash Sale 11.11 · Uji Kembar', 60, 1, 'MASSAGE', false),
    (pg_temp.id(106), 'Flash Sale 12.12 · Uji Kembar', 60, 1, 'MASSAGE', true),
    (pg_temp.id(107), 'Flash Sale 10.10 · Uji Kembar', 90, 1, 'MASSAGE', true);
  ASSERT public.member_resolve_service_id('uji kembar (60 menit)') = pg_temp.id(106), 'active preference';
  ASSERT public.member_resolve_service_id('uji kembar (90 menit)') = pg_temp.id(107), 'duration preference';

  r := public.member_claim_reward(m, 5::smallint, 'uji totok', pg_temp.id(900), 'Totok gratis');
  c := (r->>'claim_id')::uuid;
  ASSERT (SELECT service_id = pg_temp.id(103) AND service_name = 'uji totok' AND period_id IS NOT NULL FROM public.member_reward_claims WHERE id = c), 'old claim RPC';

  r := public.member_void_claim(c, pg_temp.id(804));
  ASSERT r = jsonb_build_object('status', 'ok', 'member_id', m, 'voided_by', pg_temp.id(804)), 'void shape ' || r::text;
  ASSERT (SELECT voided_by = pg_temp.id(804) AND claimed_by = pg_temp.id(900) AND milestone = 5 AND service_id = pg_temp.id(103)
          FROM public.member_claim_voids WHERE claim_id = c), 'void not recorded';
  ASSERT public.member_void_claim(c, pg_temp.id(804))->>'status' = 'not_found', 'second void';

  ASSERT public.member_claim_reward_for_service(m, 5::smallint, pg_temp.id(101), pg_temp.id(900), 'Totok gratis')->>'status' = 'invalid_service', 'inactive service';
  ASSERT public.member_claim_reward_for_service(m, 5::smallint, pg_temp.id(103), pg_temp.id(900), 'Salah')->>'status' = 'reward_changed', 'passthrough';
  r := public.member_claim_reward_for_service(m, 5::smallint, pg_temp.id(102), pg_temp.id(900), 'Totok gratis', 'Uji Totok');
  ASSERT (SELECT service_id = pg_temp.id(102) AND service_name = 'Uji Totok' FROM public.member_reward_claims WHERE id = (r->>'claim_id')::uuid), 'explicit id lost';
  r := public.member_claim_reward_for_service(m, 10::smallint, pg_temp.id(103), pg_temp.id(900), 'Treatment gratis');
  ASSERT (SELECT service_id = pg_temp.id(103) AND service_name = 'Uji Totok' FROM public.member_reward_claims WHERE id = (r->>'claim_id')::uuid), 'snapshot';
  ASSERT public.get_member_summary(m)->'claims'->0->>'claimed_by_name' = 'Admin Uji', 'claim name';

  r := public.member_redeem_birthday_for_service(m, pg_temp.id(104), pg_temp.id(900));
  ASSERT r->>'status' = 'ok', r::text;
  ASSERT (SELECT service_id = pg_temp.id(104) AND service_name = 'Uji Nama Baru' FROM public.member_birthday_redemptions WHERE member_id = m), 'birthday wrapper';
  DELETE FROM public.member_birthday_redemptions WHERE member_id = m;
  r := public.member_redeem_birthday(m, 'Uji Nama Lama', pg_temp.id(900));
  ASSERT (SELECT service_id FROM public.member_birthday_redemptions WHERE member_id = m) = pg_temp.id(104), 'old birthday RPC';
END $$;

-- 7. Periods and carry.
DO $$
DECLARE m uuid := pg_temp.id(3); p1 date := pg_temp.months_ago(30); p2 date; p3 date; r jsonb; pid uuid; s uuid; st record;
BEGIN
  p2 := (p1 + interval '12 months')::date;
  p3 := (p2 + interval '12 months')::date;
  INSERT INTO public.members (id, name, phone, birth_date, source, created_at, cycle_start)
  VALUES (m, 'Member Tiga', '6281205000003', '1985-01-01', 'cashier', (p1 + time '12:00') AT TIME ZONE 'Asia/Jakarta', p1);
  ASSERT (SELECT count(*) FROM public.member_periods WHERE member_id = m AND starts_on = p1 AND ends_on = p2) = 1, 'first period';

  INSERT INTO public.member_stamps (member_id, cycle_start, visit_date, service_name, created_by)
  SELECT m, p1, p1 + g, 'Uji', pg_temp.id(900) FROM generate_series(1, 29) g;

  -- The view is current before the roll.
  SELECT * INTO st FROM public.member_status WHERE member_id = m;
  ASSERT st.cycle_start = p3 AND st.base_tier = 0 AND st.stamp_count = 0 AND st.tier_name = 'Member' AND st.last_visit_at IS NOT NULL, 'status before roll';

  PERFORM public.member_nightly_maintenance();
  ASSERT (SELECT array_agg(starts_on ORDER BY starts_on) FROM public.member_periods WHERE member_id = m) = ARRAY[p1, p2, p3], 'chain';
  ASSERT (SELECT array_agg(carried_tier::int ORDER BY starts_on) FROM public.member_periods WHERE member_id = m) = ARRAY[0, 1, 0], 'carry after roll';

  -- The 30th stamp in p1 changes p2 and p3.
  r := public.member_add_past_stamp(m, pg_temp.id(102), p1 + 100, false, 'lupa', pg_temp.id(900), NULL, NULL);
  ASSERT r->>'status' = 'ok', r::text;
  ASSERT (SELECT array_agg(carried_tier::int ORDER BY starts_on) FROM public.member_periods WHERE member_id = m) = ARRAY[0, 2, 1], 'carry after add';
  ASSERT (SELECT base_tier FROM public.members WHERE id = m) = 1, 'base tier';
  ASSERT (SELECT p.starts_on FROM public.member_stamp_audit a JOIN public.member_periods p ON p.id = a.period_id WHERE a.member_id = m) = p1, 'audit period';

  -- p3 now carries 2 from p2's own stamps; voiding in p1 changes only p2.
  INSERT INTO public.member_stamps (member_id, cycle_start, visit_date, service_name, created_by)
  SELECT m, p2, p2 + g, 'Uji', pg_temp.id(900) FROM generate_series(1, 30) g;
  PERFORM public.member_recompute_carry(m);
  ASSERT (SELECT base_tier FROM public.members WHERE id = m) = 2, 'base tier 2';
  PERFORM public.member_correct_void_stamp((r->>'stamp_id')::uuid, false, 'salah', pg_temp.id(900), NULL, NULL);
  ASSERT (SELECT array_agg(carried_tier::int ORDER BY starts_on) FROM public.member_periods WHERE member_id = m) = ARRAY[0, 1, 2], 'middle carry stale';

  -- Both directions for the current period.
  UPDATE public.members SET base_tier = 3 WHERE id = m;
  ASSERT (SELECT carried_tier FROM public.member_periods WHERE member_id = m AND starts_on = p3) = 3, 'member to period';
  UPDATE public.member_periods SET carried_tier = 2 WHERE member_id = m AND starts_on = p3 RETURNING id INTO pid;
  ASSERT (SELECT base_tier FROM public.members WHERE id = m) = 2, 'period to member';

  SELECT * INTO st FROM public.member_status WHERE member_id = m;
  ASSERT st.effective_tier = 2 AND st.tier_name = 'Silver' AND st.benefit_label = 'diskon 5%*', 'status';
  ASSERT NOT EXISTS (
    SELECT 1 FROM public.admin_member_list_rows() l JOIN public.member_status v ON v.member_id = l.id
    WHERE (l.effective_tier, l.stamp_count, l.last_visit_at) IS DISTINCT FROM (v.effective_tier, v.stamp_count, v.last_visit_at)
  ), 'view disagrees with admin_member_list_rows';

  -- Writing by period_id fills cycle_start.
  INSERT INTO public.member_stamps (member_id, period_id, visit_date, service_name, created_by)
  VALUES (m, pid, pg_temp.today(), 'Uji', pg_temp.id(900)) RETURNING id INTO s;
  ASSERT (SELECT cycle_start FROM public.member_stamps WHERE id = s) = p3, 'cycle_start not filled';
  UPDATE public.member_stamps SET cycle_start = p2 WHERE id = s;
  ASSERT (SELECT p.starts_on FROM public.member_stamps x JOIN public.member_periods p ON p.id = x.period_id WHERE x.id = s) = p2, 'period_id not moved';
  PERFORM pg_temp.fails(format($q$INSERT INTO public.member_stamps (member_id, period_id, visit_date, service_name, created_by) VALUES (%L, %L, current_date, 'x', %L)$q$, pg_temp.id(1), pid, pg_temp.id(900)), '23514', 'member_period_mismatch');
  PERFORM pg_temp.fails(format('UPDATE public.member_periods SET starts_on = starts_on + 1 WHERE id = %L', pid), '23514', 'member_period_immutable');
END $$;

-- 8. Deletion rules.
DO $$
BEGIN
  PERFORM pg_temp.fails(format('DELETE FROM public.members WHERE id = %L', pg_temp.id(1)), '23503');
  PERFORM pg_temp.fails(format('DELETE FROM public.members WHERE id = %L', pg_temp.id(50)), '23503');
  PERFORM pg_temp.fails(format('DELETE FROM public.services WHERE id = %L', pg_temp.id(102)), '23503');
  PERFORM pg_temp.fails('DELETE FROM public.member_rewards WHERE milestone = 5', '23503');
  DELETE FROM public.members WHERE phone = '6281205000051';
  ASSERT FOUND, 'member without history not deleted';
END $$;

RESET ROLE;

ROLLBACK;

\echo 'membership-structure: all assertions passed'
