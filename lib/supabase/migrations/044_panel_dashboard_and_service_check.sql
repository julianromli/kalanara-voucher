-- ============================================================================
-- Migration 044: Panel dashboard aggregate + service check before stamping
-- ============================================================================
--
-- Apply manually (Supabase SQL editor) BEFORE deploying the app code that
-- calls panel_member_dashboard. Not applied by CI. Safe to apply ahead of the
-- deploy: the current app does not call the new function, and the
-- panel_add_stamps change only refuses a case that was wrong before.
--
-- 1. panel_member_dashboard(p_near_limit, p_frequent_limit, p_new_member_limit)
--    The panel's member dashboard used to call list_admin_members five times
--    (total + one per tier), each a full scan of admin_member_list_rows, plus
--    the follow-up function and four "today" queries. This returns everything
--    in one call: one member scan for the level counts, the follow-up groups
--    from list_admin_member_follow_up (same rules as the voucher admin), and
--    today's stamps, claims and new members bounded by Jakarta midnight on
--    both sides, so future-dated rows are not counted as today.
--    Read only (STABLE), SECURITY INVOKER, service_role only.
--
-- 2. panel_add_stamps: check the service before stamping.
--    member_add_stamp returns 'capped' before it checks the service, so a
--    member at 30 stamps could "stamp" with an inactive service and the
--    receipt key was stored (consumed). The service is now checked first
--    (after the replay check, so a stored receipt still replays), and an
--    invalid service never stores the receipt. Everything else is unchanged
--    from migration 043.
--
-- Rollback:
--   DROP FUNCTION public.panel_member_dashboard(integer, integer, integer);
--   and re-run the panel_add_stamps definition from migration 043.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.panel_add_stamps(
  p_member_id uuid,
  p_service_id uuid,
  p_actor_id uuid,
  p_count integer,
  p_receipt_key text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  clean_key text := btrim(COALESCE(p_receipt_key, ''));
  existing public.panel_stamp_receipts;
  step jsonb;
  first_step jsonb;
  last_step jsonb;
  added_ids uuid[] := '{}';
  opened text[] := '{}';
  was_capped boolean := false;
  result jsonb;
BEGIN
  IF clean_key = ''
    OR char_length(clean_key) > 120
    OR p_member_id IS NULL
    OR p_service_id IS NULL
    OR p_actor_id IS NULL
    OR p_count IS NULL
    OR p_count < 1
    OR p_count > 30
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Two calls with the same key (panel retry racing the first try) wait here,
  -- so the second one sees the stored receipt instead of stamping again.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('panel_stamp_receipt:' || clean_key, 0)
  );

  SELECT *
  INTO existing
  FROM public.panel_stamp_receipts
  WHERE receipt_key = clean_key;

  IF FOUND THEN
    IF existing.member_id IS DISTINCT FROM p_member_id THEN
      RETURN jsonb_build_object('status', 'receipt_conflict');
    END IF;
    RETURN existing.result || jsonb_build_object('replayed', true);
  END IF;

  PERFORM 1 FROM public.members WHERE id = p_member_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  -- Checked here, before the cap: member_add_stamp reports 'capped' without
  -- looking at the service, which used to store a receipt for a bad service.
  PERFORM 1 FROM public.services WHERE id = p_service_id AND is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid_service');
  END IF;

  FOR i IN 1..p_count LOOP
    step := public.member_add_stamp(p_member_id, p_service_id, p_actor_id, true);

    IF step->>'status' = 'ok' THEN
      added_ids := array_append(added_ids, (step->>'stamp_id')::uuid);
      first_step := COALESCE(first_step, step);
      last_step := step;
      IF step->>'opened_reward' IS NOT NULL THEN
        opened := array_append(opened, step->>'opened_reward');
      END IF;
    ELSIF step->>'status' = 'capped' THEN
      was_capped := true;
      last_step := COALESCE(last_step, step);
      EXIT;
    ELSIF cardinality(added_ids) = 0 THEN
      -- invalid_service (service switched off mid-call): nothing written,
      -- nothing stored, so a retry with a valid service can use this key.
      RETURN step;
    ELSE
      RAISE EXCEPTION 'panel_add_stamps: unexpected status %', step->>'status';
    END IF;
  END LOOP;

  result := jsonb_build_object(
    'status', 'ok',
    'receipt_key', clean_key,
    'member_id', p_member_id,
    'requested', p_count,
    'added', cardinality(added_ids),
    'capped', was_capped,
    'stamp_ids', to_jsonb(added_ids),
    'count', (last_step->>'count')::integer,
    'tier_before', first_step->'tier_before',
    'tier_after', COALESCE(last_step->'tier_after', first_step->'tier_after'),
    'opened_rewards', to_jsonb(opened),
    'reset_on', last_step->'reset_on'
  );

  INSERT INTO public.panel_stamp_receipts (
    receipt_key,
    member_id,
    service_id,
    requested_count,
    stamp_ids,
    result,
    created_by
  )
  VALUES (
    clean_key,
    p_member_id,
    p_service_id,
    p_count,
    added_ids,
    result,
    p_actor_id
  );

  RETURN result || jsonb_build_object('replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.panel_add_stamps(uuid, uuid, uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.panel_add_stamps(uuid, uuid, uuid, integer, text)
  TO service_role;

CREATE FUNCTION public.panel_member_dashboard(
  p_near_limit integer,
  p_frequent_limit integer,
  p_new_member_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  day_start timestamptz :=
    (pg_catalog.date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta')) AT TIME ZONE 'Asia/Jakarta';
  day_end timestamptz := day_start + interval '1 day';
  levels jsonb;
  follow_up jsonb;
  today jsonb;
BEGIN
  SELECT jsonb_build_object(
    'total', count(*),
    'by_tier', jsonb_build_object(
      '0', count(*) FILTER (WHERE member_list.effective_tier = 0),
      '1', count(*) FILTER (WHERE member_list.effective_tier = 1),
      '2', count(*) FILTER (WHERE member_list.effective_tier = 2),
      '3', count(*) FILTER (WHERE member_list.effective_tier = 3)
    )
  )
  INTO levels
  FROM public.admin_member_list_rows() AS member_list;

  SELECT COALESCE(jsonb_agg(to_jsonb(follow)), '[]'::jsonb)
  INTO follow_up
  FROM public.list_admin_member_follow_up(p_near_limit, p_frequent_limit) AS follow;

  today := jsonb_build_object(
    'stamps', (
      SELECT count(*)
      FROM public.member_stamps AS stamp
      WHERE stamp.created_at >= day_start
        AND stamp.created_at < day_end
        AND stamp.voided_at IS NULL
    ),
    'claims', (
      SELECT count(*)
      FROM public.member_reward_claims AS claim
      WHERE claim.claimed_at >= day_start
        AND claim.claimed_at < day_end
    ),
    'new_members', (
      SELECT count(*)
      FROM public.members AS member_row
      WHERE member_row.created_at >= day_start
        AND member_row.created_at < day_end
    ),
    'new_member_list', (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', newest.id,
            'name', newest.name,
            'phone', newest.phone,
            'source', newest.source,
            'created_at', newest.created_at
          )
          ORDER BY newest.created_at DESC
        ),
        '[]'::jsonb
      )
      FROM (
        SELECT member_row.id, member_row.name, member_row.phone, member_row.source, member_row.created_at
        FROM public.members AS member_row
        WHERE member_row.created_at >= day_start
          AND member_row.created_at < day_end
        ORDER BY member_row.created_at DESC
        LIMIT GREATEST(COALESCE(p_new_member_limit, 20), 0)
      ) AS newest
    )
  );

  RETURN jsonb_build_object(
    'levels', levels,
    'follow_up', follow_up,
    'today', today,
    'day_start', day_start,
    'day_end', day_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panel_member_dashboard(integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.panel_member_dashboard(integer, integer, integer)
  TO service_role;
