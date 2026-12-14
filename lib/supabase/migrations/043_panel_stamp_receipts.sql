-- ============================================================================
-- Migration 043: Panel stamp receipts (idempotent stamping from panel receipts)
-- ============================================================================
--
-- Apply manually, only after Faiz approves. Not applied by CI.
--
-- The cashier panel (panel.kalanaraspa.com) gives 1 stamp per Rp250.000 on a
-- paid receipt (nota). It calls POST /api/panel/members/{id}/stamps, which calls
-- panel_add_stamps once per receipt:
--   * One call, one transaction: all stamps of a receipt land, or none do.
--   * Idempotent per receipt_key: a retry returns the stored result and adds
--     nothing. The same key for another member returns receipt_conflict.
--   * Loops member_add_stamp with p_confirm_same_day = true (stamps 2..n of one
--     receipt are always on the same day) and stops at the 30-stamp cap.
--   * Stores the stamp ids, so the panel can void a cancelled receipt later
--     (POST /api/panel/receipts/void).
--
-- Rollback:
--   DROP FUNCTION public.panel_add_stamps(uuid, uuid, uuid, integer, text);
--   DROP TABLE public.panel_stamp_receipts;
-- ============================================================================

CREATE TABLE public.panel_stamp_receipts (
  receipt_key text PRIMARY KEY,
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE CASCADE,
  service_id uuid,
  requested_count smallint NOT NULL,
  stamp_ids uuid[] NOT NULL DEFAULT '{}',
  result jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT panel_stamp_receipts_key_length CHECK (
    char_length(receipt_key) BETWEEN 1 AND 120
  ),
  CONSTRAINT panel_stamp_receipts_count_range CHECK (
    requested_count BETWEEN 1 AND 30
  )
);

CREATE INDEX panel_stamp_receipts_member_created_idx
  ON public.panel_stamp_receipts (member_id, created_at DESC);

ALTER TABLE public.panel_stamp_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.panel_stamp_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.panel_stamp_receipts TO service_role;

CREATE FUNCTION public.panel_add_stamps(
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
      -- invalid_service: nothing written, nothing stored, so a retry with a
      -- valid service can still use this receipt key.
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
