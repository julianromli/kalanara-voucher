-- ============================================================================
-- Migration 050: Membership structure (actors, periods, visits, validation)
-- ============================================================================
--
-- Apply manually, in order 045-052, before deploying the app code.
-- See docs/database-rollout.md. Needs 046. Does not depend on 047-049.
--
-- Zero downtime: every existing function keeps its signature and return
-- shape. Superseded columns stay filled by triggers and carry a
-- 'DEPRECATED:' comment.
--
-- 1. Actors (F11): every *_by column references actors. Unknown ids become
--    external actors. History functions read names from actors.
-- 2. Services (F11): claims and birthday redemptions get service_id.
--    member_claim_reward_for_service and member_redeem_birthday_for_service
--    accept p_service_id. Claims reference member_rewards.
-- 3. member_periods and member_visits (F12). list_panel_receipts reads the
--    stamps of a receipt through member_stamps.visit_id.
-- 4. Field rules (F14): minimum age, void consistency, required follow-up
--    fields, member_code format.
-- 5. member_tiers and followup_stages (F15) replace fixed lists.
-- 6. member_status view (F16). The unused member_followup_due cache goes.
-- 7. ON DELETE RESTRICT protects membership history (F6).
-- 8. members.customer_id follows members.phone (F10).
-- 9. member_claim_voids keeps a copy of every undone claim.
-- ============================================================================

BEGIN;

-- Take the locks up front, in the order the app takes them, so no stamp or
-- claim lands between the backfill and the new triggers.
LOCK TABLE public.members, public.member_stamps, public.member_reward_claims,
  public.member_birthday_redemptions, public.member_followups,
  public.member_stamp_audit, public.member_profile_audit,
  public.panel_stamp_receipts, public.member_rewards, public.member_signup_qr
  IN SHARE ROW EXCLUSIVE MODE;

DROP TABLE IF EXISTS public.member_followup_due;

-- ---------------------------------------------------------------------------
-- 1. Validation tables
-- ---------------------------------------------------------------------------

CREATE TABLE public.member_tiers (
  tier smallint PRIMARY KEY CHECK (tier >= 0),
  name text NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  min_stamps integer NOT NULL UNIQUE CHECK (min_stamps >= 0),
  benefit_label text CHECK (benefit_label IS NULL OR btrim(benefit_label) <> ''),
  discount_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100)
);
COMMENT ON TABLE public.member_tiers IS
  'Membership levels. A member reaches a level with min_stamps open stamps in one period. benefit_label is NULL when the level has no benefit.';

INSERT INTO public.member_tiers (tier, name, min_stamps, benefit_label, discount_percent) VALUES
  (0, 'Member', 0, NULL, 0),
  (1, 'Bronze', 10, NULL, 0),
  (2, 'Silver', 20, 'diskon 5%*', 5),
  (3, 'Gold', 30, 'diskon 10%*', 10);

CREATE TABLE public.followup_stages (
  stage text PRIMARY KEY CHECK (btrim(stage) <> ''),
  min_days integer UNIQUE CHECK (min_days >= 0),
  label text NOT NULL CHECK (btrim(label) <> ''),
  sort_order integer NOT NULL
);
COMMENT ON TABLE public.followup_stages IS
  'Follow-up stages. min_days is the number of days after the last treatment. It is NULL for stages that do not depend on inactivity (birthday).';

INSERT INTO public.followup_stages (stage, min_days, label, sort_order) VALUES
  ('day30', 30, 'Hari ke-30', 1),
  ('day60', 60, 'Hari ke-60', 2),
  ('day90', 90, 'Hari ke-90', 3),
  ('day120', 120, 'Hari ke-120', 4),
  ('birthday', NULL, 'Ulang tahun', 5);

CREATE OR REPLACE FUNCTION public.member_tier_from_stamps(p_count integer)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT tiers.tier
      FROM public.member_tiers AS tiers
      WHERE tiers.min_stamps <= p_count
      ORDER BY tiers.min_stamps DESC
      LIMIT 1
    ),
    0::smallint
  );
$$;

CREATE OR REPLACE FUNCTION public.member_followup_stage(p_days integer)
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT stages.stage
  FROM public.followup_stages AS stages
  WHERE stages.min_days <= p_days
  ORDER BY stages.min_days DESC
  LIMIT 1;
$$;

ALTER TABLE public.members
  DROP CONSTRAINT members_base_tier_known,
  ADD CONSTRAINT members_base_tier_fkey
    FOREIGN KEY (base_tier) REFERENCES public.member_tiers (tier) ON DELETE RESTRICT;
CREATE INDEX members_base_tier_idx ON public.members (base_tier);

ALTER TABLE public.member_followups
  DROP CONSTRAINT member_followups_stage_known,
  ADD CONSTRAINT member_followups_stage_fkey
    FOREIGN KEY (stage) REFERENCES public.followup_stages (stage) ON DELETE RESTRICT;
CREATE INDEX member_followups_stage_idx ON public.member_followups (stage);

-- member_rewards is now the list of milestones. 30 is the stamp cap.
ALTER TABLE public.member_rewards
  DROP CONSTRAINT member_rewards_milestone_known,
  ADD CONSTRAINT member_rewards_milestone_range CHECK (milestone BETWEEN 1 AND 30);

-- ---------------------------------------------------------------------------
-- 2. Field rules
-- ---------------------------------------------------------------------------

ALTER TABLE public.members
  ADD CONSTRAINT members_member_code_format CHECK (member_code ~ '^[0-9A-HJKMNP-TV-Z]{6}$');

-- Legacy rows without an author get the system actor.
UPDATE public.member_stamps
SET voided_by = '00000000-0000-0000-0000-000000000001'
WHERE voided_at IS NOT NULL AND voided_by IS NULL;

ALTER TABLE public.member_stamps
  ADD CONSTRAINT member_stamps_void_consistent CHECK ((voided_at IS NULL) = (voided_by IS NULL));

UPDATE public.member_followups
SET marked_by = COALESCE(marked_by, '00000000-0000-0000-0000-000000000001'),
    marked_at = COALESCE(marked_at, anchor_date::timestamp AT TIME ZONE 'Asia/Jakarta')
WHERE marked_by IS NULL OR marked_at IS NULL;

ALTER TABLE public.member_followups
  ALTER COLUMN marked_at SET DEFAULT now(),
  ALTER COLUMN marked_at SET NOT NULL,
  ALTER COLUMN marked_by SET NOT NULL;

-- A trigger, not a CHECK: rows stored before this rule stay editable while
-- their birth_date is unchanged, and the minimum age depends on today.
CREATE FUNCTION public.members_check_birth_date()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_min_age integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.birth_date IS NOT DISTINCT FROM OLD.birth_date THEN
    RETURN NEW;
  END IF;
  IF NEW.birth_date IS NULL THEN
    RETURN NEW; -- NOT NULL reports this.
  END IF;

  IF NEW.birth_date < DATE '1900-01-01' OR NEW.birth_date > v_today THEN
    RAISE EXCEPTION 'invalid_birth_date' USING ERRCODE = '23514';
  END IF;

  SELECT settings.member_min_age_years INTO v_min_age FROM public.app_settings AS settings;
  v_min_age := COALESCE(v_min_age, 12);

  IF (NEW.birth_date + make_interval(years => v_min_age))::date > v_today THEN
    RAISE EXCEPTION 'member_too_young'
      USING ERRCODE = '23514', DETAIL = format('Minimum age is %s years.', v_min_age);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER members_check_birth_date_trg
  BEFORE INSERT OR UPDATE OF birth_date ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.members_check_birth_date();

-- ---------------------------------------------------------------------------
-- 3. Customer link
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.members_link_customer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.phone IS DISTINCT FROM OLD.phone THEN
    NEW.customer_id := public.ensure_customer(NEW.phone, NEW.name, NULL, false);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER members_link_customer_trg
  BEFORE INSERT OR UPDATE OF phone ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.members_link_customer();

-- ---------------------------------------------------------------------------
-- 4. Deletion rules
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'member_stamps', 'member_reward_claims', 'member_birthday_redemptions',
    'member_followups', 'member_profile_audit', 'member_stamp_audit',
    'panel_stamp_receipts'
  ] LOOP
    EXECUTE format(
      'ALTER TABLE public.%1$I DROP CONSTRAINT %2$I, ADD CONSTRAINT %2$I FOREIGN KEY (member_id) REFERENCES public.members (id) ON DELETE RESTRICT',
      v_table, v_table || '_member_id_fkey'
    );
  END LOOP;
END
$$;

ALTER TABLE public.member_stamps
  DROP CONSTRAINT member_stamps_service_id_fkey,
  ADD CONSTRAINT member_stamps_service_id_fkey
    FOREIGN KEY (service_id) REFERENCES public.services (id) ON DELETE RESTRICT;
CREATE INDEX member_stamps_service_id_idx ON public.member_stamps (service_id);

ALTER TABLE public.member_stamp_audit
  DROP CONSTRAINT member_stamp_audit_stamp_id_fkey,
  ADD CONSTRAINT member_stamp_audit_stamp_id_fkey
    FOREIGN KEY (stamp_id) REFERENCES public.member_stamps (id) ON DELETE RESTRICT;

-- ---------------------------------------------------------------------------
-- 5. Services and milestones on claims, redemptions and receipts
-- ---------------------------------------------------------------------------

-- Finds the service behind a stored service name. Order: exact name, then
-- service_name_key, then names that stamps used before. Inside each step an
-- active service wins, then one whose duration matches "(N menit)".
CREATE FUNCTION public.member_resolve_service_id(p_service_name text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_name text := NULLIF(btrim(COALESCE(p_service_name, '')), '');
  v_key text;
  v_minutes integer;
  v_id uuid;
BEGIN
  IF v_name IS NULL THEN
    RETURN NULL;
  END IF;
  v_key := public.service_name_key(v_name);
  v_minutes := substring(public.clean_service_name(v_name) FROM '(?i)\(\s*([0-9]{1,4})\s*menit\s*\)\s*$')::integer;

  SELECT service.id INTO v_id
  FROM public.services AS service
  WHERE btrim(service.name) = v_name
  ORDER BY service.is_active DESC, service.updated_at DESC, service.id
  LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT service.id INTO v_id
  FROM public.services AS service
  WHERE public.service_name_key(service.name) = v_key
  ORDER BY service.is_active DESC, (service.duration = v_minutes) DESC NULLS LAST,
    service.updated_at DESC, service.id
  LIMIT 1;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT history.service_id INTO v_id
  FROM (
    SELECT stamp.service_id, stamp.service_name, max(stamp.created_at) AS last_used
    FROM public.member_stamps AS stamp
    WHERE stamp.service_id IS NOT NULL
    GROUP BY stamp.service_id, stamp.service_name
  ) AS history
  JOIN public.services AS service ON service.id = history.service_id
  WHERE public.service_name_key(history.service_name) = v_key
  ORDER BY (btrim(history.service_name) = v_name) DESC, service.is_active DESC,
    (service.duration = v_minutes) DESC NULLS LAST, history.last_used DESC, history.service_id
  LIMIT 1;
  RETURN v_id;
END;
$$;

ALTER TABLE public.member_reward_claims
  ADD COLUMN service_id uuid REFERENCES public.services (id) ON DELETE RESTRICT;
ALTER TABLE public.member_birthday_redemptions
  ADD COLUMN service_id uuid REFERENCES public.services (id) ON DELETE RESTRICT;

CREATE TEMP TABLE member_service_backfill ON COMMIT DROP AS
SELECT names.service_name, public.member_resolve_service_id(names.service_name) AS service_id
FROM (
  SELECT service_name FROM public.member_reward_claims WHERE service_name IS NOT NULL
  UNION
  SELECT service_name FROM public.member_birthday_redemptions WHERE service_name IS NOT NULL
) AS names;

UPDATE public.member_reward_claims AS claim
SET service_id = found.service_id
FROM member_service_backfill AS found
WHERE found.service_name = claim.service_name AND found.service_id IS NOT NULL;

UPDATE public.member_birthday_redemptions AS redemption
SET service_id = found.service_id
FROM member_service_backfill AS found
WHERE found.service_name = redemption.service_name AND found.service_id IS NOT NULL;

CREATE INDEX member_reward_claims_service_id_idx ON public.member_reward_claims (service_id);
CREATE INDEX member_birthday_redemptions_service_id_idx ON public.member_birthday_redemptions (service_id);

COMMENT ON COLUMN public.member_reward_claims.service_name IS
  'Service name at claim time (snapshot). Use service_id to find the service.';
COMMENT ON COLUMN public.member_birthday_redemptions.service_name IS
  'Service name at redemption time (snapshot). Use service_id to find the service.';

-- The *_for_service wrappers pass their service id through a
-- per-transaction setting, because they call the old functions.
CREATE FUNCTION public.member_fill_service_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.service_id IS NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.service_id := NULLIF(current_setting('membership.service_id', true), '')::uuid;
    END IF;
    IF NEW.service_id IS NULL THEN
      NEW.service_id := public.member_resolve_service_id(NEW.service_name);
    END IF;
  ELSIF NEW.service_name IS NULL THEN
    SELECT service.name INTO NEW.service_name FROM public.services AS service WHERE service.id = NEW.service_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER member_reward_claims_fill_service_trg
  BEFORE INSERT OR UPDATE OF service_id, service_name ON public.member_reward_claims
  FOR EACH ROW EXECUTE FUNCTION public.member_fill_service_id();
CREATE TRIGGER member_birthday_redemptions_fill_service_trg
  BEFORE INSERT OR UPDATE OF service_id, service_name ON public.member_birthday_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.member_fill_service_id();

-- A claim for a milestone that has no member_rewards row gets an
-- unconfigured row, so the foreign key holds.
INSERT INTO public.member_rewards (milestone)
SELECT DISTINCT claim.milestone FROM public.member_reward_claims AS claim
ON CONFLICT (milestone) DO NOTHING;

ALTER TABLE public.member_reward_claims
  DROP CONSTRAINT member_reward_claims_milestone_known,
  ADD CONSTRAINT member_reward_claims_milestone_fkey
    FOREIGN KEY (milestone) REFERENCES public.member_rewards (milestone) ON DELETE RESTRICT;
CREATE INDEX member_reward_claims_milestone_idx ON public.member_reward_claims (milestone);

UPDATE public.panel_stamp_receipts AS receipt
SET service_id = NULL
WHERE receipt.service_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.services AS service WHERE service.id = receipt.service_id);

ALTER TABLE public.panel_stamp_receipts
  ADD CONSTRAINT panel_stamp_receipts_service_id_fkey
    FOREIGN KEY (service_id) REFERENCES public.services (id) ON DELETE RESTRICT;
CREATE INDEX panel_stamp_receipts_service_id_idx ON public.panel_stamp_receipts (service_id);

-- ---------------------------------------------------------------------------
-- 6. Periods
-- ---------------------------------------------------------------------------

CREATE TABLE public.member_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  carried_tier smallint NOT NULL DEFAULT 0 REFERENCES public.member_tiers (tier) ON DELETE RESTRICT,
  CONSTRAINT member_periods_unique_start UNIQUE (member_id, starts_on),
  CONSTRAINT member_periods_range CHECK (ends_on > starts_on)
);
-- Every member has a period row. CASCADE here keeps a member without any
-- history deletable; stamps, claims and audit rows restrict their period.
CREATE INDEX member_periods_carried_tier_idx ON public.member_periods (carried_tier);
COMMENT ON TABLE public.member_periods IS
  'One row per 12-month membership period. ends_on is the reset date (exclusive). carried_tier is the level carried in from the previous period. Triggers keep the current row equal to members.cycle_start and members.base_tier.';
COMMENT ON COLUMN public.member_periods.ends_on IS 'Reset date. The period covers starts_on up to, not including, ends_on.';

-- Brings the period rows of one member in line with members and its stamps.
-- The chain steps 12 months at a time from the origin, like
-- member_preview_cycle. With p_recompute, past periods get the carry that
-- member_recompute_carry would compute. Without it, stored past carries stay.
CREATE FUNCTION public.member_sync_periods(p_member_id uuid, p_recompute boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_current date;
  v_base smallint;
  v_start date;
  v_end date;
  v_tier smallint := 0;
  v_stored smallint;
  v_count integer;
  v_steps integer := 0;
BEGIN
  SELECT member.cycle_start, member.base_tier INTO v_current, v_base
  FROM public.members AS member WHERE member.id = p_member_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_start := public.member_origin_cycle(p_member_id);
  WHILE v_start < v_current LOOP
    v_end := (v_start + interval '12 months')::date;

    SELECT period.carried_tier INTO v_stored
    FROM public.member_periods AS period
    WHERE period.member_id = p_member_id AND period.starts_on = v_start;

    IF NOT FOUND THEN
      INSERT INTO public.member_periods (member_id, starts_on, ends_on, carried_tier)
      VALUES (p_member_id, v_start, LEAST(v_end, v_current), v_tier)
      ON CONFLICT (member_id, starts_on) DO NOTHING;
    ELSIF NOT p_recompute THEN
      v_tier := v_stored;
    ELSIF v_stored <> v_tier THEN
      UPDATE public.member_periods AS period SET carried_tier = v_tier
      WHERE period.member_id = p_member_id AND period.starts_on = v_start;
    END IF;

    SELECT count(*)::integer INTO v_count
    FROM public.member_stamps AS stamp
    WHERE stamp.member_id = p_member_id AND stamp.cycle_start = v_start AND stamp.voided_at IS NULL;

    v_tier := GREATEST(GREATEST(public.member_tier_from_stamps(v_count), v_tier) - 1, 0)::smallint;
    v_start := v_end;
    v_steps := v_steps + 1;
    IF v_steps > 200 THEN
      RAISE EXCEPTION 'member_cycle_roll_limit';
    END IF;
  END LOOP;

  INSERT INTO public.member_periods AS period (member_id, starts_on, ends_on, carried_tier)
  VALUES (p_member_id, v_current, (v_current + interval '12 months')::date, v_base)
  ON CONFLICT (member_id, starts_on) DO UPDATE SET carried_tier = EXCLUDED.carried_tier
  WHERE period.carried_tier <> EXCLUDED.carried_tier;

  PERFORM public.member_fit_period_ends(p_member_id);
END;
$$;

-- A period ends after 12 months, or earlier when the next period starts sooner.
CREATE FUNCTION public.member_fit_period_ends(p_member_id uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.member_periods AS period
  SET ends_on = fitted.ends_on
  FROM (
    SELECT
      p.id,
      LEAST(
        (p.starts_on + interval '12 months')::date,
        lead(p.starts_on) OVER (ORDER BY p.starts_on)
      ) AS ends_on
    FROM public.member_periods AS p
    WHERE p.member_id = p_member_id
  ) AS fitted
  WHERE period.id = fitted.id AND period.ends_on <> fitted.ends_on;
$$;

-- Returns the period that starts on p_starts_on and creates it when missing.
CREATE FUNCTION public.member_ensure_period(p_member_id uuid, p_starts_on date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT period.id INTO v_id FROM public.member_periods AS period
  WHERE period.member_id = p_member_id AND period.starts_on = p_starts_on;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  PERFORM public.member_sync_periods(p_member_id, false);
  SELECT period.id INTO v_id FROM public.member_periods AS period
  WHERE period.member_id = p_member_id AND period.starts_on = p_starts_on;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  -- Off the chain (manual data). Keep the date the caller gave.
  INSERT INTO public.member_periods AS period (member_id, starts_on, ends_on)
  VALUES (p_member_id, p_starts_on, (p_starts_on + interval '12 months')::date)
  ON CONFLICT (member_id, starts_on) DO UPDATE SET starts_on = EXCLUDED.starts_on
  RETURNING period.id INTO v_id;
  PERFORM public.member_fit_period_ends(p_member_id);
  RETURN v_id;
END;
$$;

DO $$
BEGIN
  PERFORM public.member_sync_periods(member.id, true) FROM public.members AS member;
END
$$;

INSERT INTO public.member_periods (member_id, starts_on, ends_on)
SELECT used.member_id, used.cycle_start, (used.cycle_start + interval '12 months')::date
FROM (
  SELECT member_id, cycle_start FROM public.member_stamps
  UNION SELECT member_id, cycle_start FROM public.member_reward_claims
  UNION SELECT member_id, cycle_start FROM public.member_stamp_audit
) AS used
ON CONFLICT (member_id, starts_on) DO NOTHING;

DO $$
BEGIN
  PERFORM public.member_fit_period_ends(multi.member_id)
  FROM (SELECT member_id FROM public.member_periods GROUP BY member_id HAVING count(*) > 1) AS multi;
END
$$;

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['member_stamps', 'member_reward_claims', 'member_stamp_audit'] LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN period_id uuid REFERENCES public.member_periods (id) ON DELETE RESTRICT',
      v_table
    );
    EXECUTE format(
      'UPDATE public.%I AS child SET period_id = period.id FROM public.member_periods AS period WHERE period.member_id = child.member_id AND period.starts_on = child.cycle_start',
      v_table
    );
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN period_id SET NOT NULL', v_table);
    EXECUTE format('CREATE INDEX %I ON public.%I (period_id)', v_table || '_period_id_idx', v_table);
    EXECUTE format(
      'COMMENT ON COLUMN public.%I.cycle_start IS %L',
      v_table, 'DEPRECATED: kept in sync for rollout compatibility. Use period_id (member_periods.starts_on).'
    );
  END LOOP;
END
$$;

COMMENT ON COLUMN public.members.cycle_start IS
  'DEPRECATED: kept in sync for rollout compatibility. Use member_periods.starts_on or member_status.cycle_start.';
COMMENT ON COLUMN public.members.base_tier IS
  'DEPRECATED: kept in sync for rollout compatibility. Use member_periods.carried_tier or member_status.base_tier.';

-- Accepts either cycle_start (old callers) or period_id (new callers).
CREATE FUNCTION public.member_fill_period()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_period public.member_periods;
  v_by_id boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_by_id := NEW.period_id IS NOT NULL;
  ELSE
    v_by_id := NEW.period_id IS NOT NULL AND NEW.period_id IS DISTINCT FROM OLD.period_id;
    IF v_by_id AND NEW.cycle_start IS NOT DISTINCT FROM OLD.cycle_start THEN
      NEW.cycle_start := NULL;
    ELSIF NOT v_by_id
      AND NEW.period_id IS NOT NULL
      AND NEW.cycle_start IS NOT DISTINCT FROM OLD.cycle_start
      AND NEW.member_id IS NOT DISTINCT FROM OLD.member_id
    THEN
      RETURN NEW;
    END IF;
  END IF;

  IF v_by_id THEN
    SELECT * INTO v_period FROM public.member_periods AS period WHERE period.id = NEW.period_id;
    IF NOT FOUND THEN
      RETURN NEW; -- The foreign key reports this.
    END IF;
    IF v_period.member_id IS DISTINCT FROM NEW.member_id
      OR (NEW.cycle_start IS NOT NULL AND NEW.cycle_start <> v_period.starts_on)
    THEN
      RAISE EXCEPTION 'member_period_mismatch' USING ERRCODE = '23514';
    END IF;
    NEW.cycle_start := v_period.starts_on;
  ELSIF NEW.member_id IS NOT NULL AND NEW.cycle_start IS NOT NULL THEN
    NEW.period_id := public.member_ensure_period(NEW.member_id, NEW.cycle_start);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER member_stamps_fill_period_trg
  BEFORE INSERT OR UPDATE OF period_id, cycle_start, member_id ON public.member_stamps
  FOR EACH ROW EXECUTE FUNCTION public.member_fill_period();
CREATE TRIGGER member_reward_claims_fill_period_trg
  BEFORE INSERT OR UPDATE OF period_id, cycle_start, member_id ON public.member_reward_claims
  FOR EACH ROW EXECUTE FUNCTION public.member_fill_period();
CREATE TRIGGER member_stamp_audit_fill_period_trg
  BEFORE INSERT OR UPDATE OF period_id, cycle_start, member_id ON public.member_stamp_audit
  FOR EACH ROW EXECUTE FUNCTION public.member_fill_period();

CREATE FUNCTION public.members_sync_periods()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.member_sync_periods(NEW.id, false);
  ELSIF pg_trigger_depth() = 1
    AND (NEW.cycle_start IS DISTINCT FROM OLD.cycle_start OR NEW.base_tier IS DISTINCT FROM OLD.base_tier)
  THEN
    PERFORM public.member_sync_periods(NEW.id, false);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER members_sync_periods_trg
  AFTER INSERT OR UPDATE OF cycle_start, base_tier ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.members_sync_periods();

-- member_recompute_carry rewrites members.base_tier, often with the same
-- value, while the carry of a middle period changed. So a change to the
-- stamps of a past period recomputes the past carries here.
CREATE FUNCTION public.member_stamps_recompute_periods()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_member uuid;
  v_start date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_member := OLD.member_id;
    v_start := OLD.cycle_start;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.voided_at IS NOT DISTINCT FROM OLD.voided_at AND NEW.cycle_start = OLD.cycle_start THEN
      RETURN NULL;
    END IF;
    v_member := NEW.member_id;
    v_start := LEAST(NEW.cycle_start, OLD.cycle_start);
  ELSE
    v_member := NEW.member_id;
    v_start := NEW.cycle_start;
  END IF;

  IF EXISTS (SELECT 1 FROM public.members AS member WHERE member.id = v_member AND v_start < member.cycle_start) THEN
    PERFORM public.member_sync_periods(v_member, true);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER member_stamps_recompute_periods_trg
  AFTER INSERT OR DELETE OR UPDATE OF voided_at, cycle_start, period_id ON public.member_stamps
  FOR EACH ROW EXECUTE FUNCTION public.member_stamps_recompute_periods();

-- The other direction: a direct change to the current period's carry.
CREATE FUNCTION public.member_periods_sync_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.member_id <> OLD.member_id OR NEW.starts_on <> OLD.starts_on THEN
    RAISE EXCEPTION 'member_period_immutable' USING ERRCODE = '23514';
  END IF;
  IF pg_trigger_depth() = 1 AND NEW.carried_tier <> OLD.carried_tier THEN
    UPDATE public.members AS member SET base_tier = NEW.carried_tier
    WHERE member.id = NEW.member_id AND member.cycle_start = NEW.starts_on
      AND member.base_tier <> NEW.carried_tier;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER member_periods_sync_member_trg
  AFTER UPDATE ON public.member_periods
  FOR EACH ROW EXECUTE FUNCTION public.member_periods_sync_member();

-- ---------------------------------------------------------------------------
-- 7. Visits
-- ---------------------------------------------------------------------------

CREATE TABLE public.member_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  visit_date date NOT NULL,
  source text NOT NULL CHECK (source IN ('admin', 'panel', 'correction')),
  receipt_key text UNIQUE REFERENCES public.panel_stamp_receipts (receipt_key) ON DELETE RESTRICT,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_visits_receipt_matches_source CHECK ((source = 'panel') = (receipt_key IS NOT NULL))
);
CREATE UNIQUE INDEX member_visits_one_per_day_idx
  ON public.member_visits (member_id, visit_date) WHERE receipt_key IS NULL;
CREATE INDEX member_visits_member_created_idx ON public.member_visits (member_id, created_at DESC);
COMMENT ON TABLE public.member_visits IS
  'One visit per panel receipt (receipt_key set), otherwise one visit per member per day. source, created_by and created_at describe how the visit was first recorded.';

ALTER TABLE public.member_stamps
  ADD COLUMN visit_id uuid REFERENCES public.member_visits (id) ON DELETE RESTRICT,
  ADD COLUMN visit_position integer CHECK (visit_position > 0);
COMMENT ON COLUMN public.member_stamps.visit_position IS
  'Order of the stamp inside its visit, starting at 1. For a panel receipt this is the order in which the stamps were given.';

-- Backfill: receipts first, then one visit per member and day.
INSERT INTO public.member_visits (member_id, visit_date, source, receipt_key, created_by, created_at)
SELECT
  receipt.member_id,
  COALESCE(
    (SELECT min(stamp.visit_date) FROM public.member_stamps AS stamp
     WHERE stamp.id = ANY (receipt.stamp_ids) AND stamp.member_id = receipt.member_id),
    (receipt.created_at AT TIME ZONE 'Asia/Jakarta')::date
  ),
  'panel', receipt.receipt_key, receipt.created_by, receipt.created_at
FROM public.panel_stamp_receipts AS receipt;

UPDATE public.member_stamps AS stamp
SET visit_id = linked.visit_id, visit_position = linked.position
FROM (
  SELECT DISTINCT ON (item.stamp_id) item.stamp_id, visit.id AS visit_id, visit.member_id, item.position
  FROM public.panel_stamp_receipts AS receipt
  JOIN public.member_visits AS visit ON visit.receipt_key = receipt.receipt_key
  CROSS JOIN LATERAL unnest(receipt.stamp_ids) WITH ORDINALITY AS item (stamp_id, position)
  ORDER BY item.stamp_id, receipt.created_at, receipt.receipt_key
) AS linked
WHERE stamp.id = linked.stamp_id AND stamp.member_id = linked.member_id;

INSERT INTO public.member_visits (member_id, visit_date, source, created_by, created_at)
SELECT DISTINCT ON (stamp.member_id, stamp.visit_date)
  stamp.member_id,
  stamp.visit_date,
  CASE WHEN EXISTS (
    SELECT 1 FROM public.member_stamp_audit AS audit
    WHERE audit.stamp_id = stamp.id AND audit.action IN ('add_past', 'visit_date')
  ) THEN 'correction' ELSE 'admin' END,
  stamp.created_by,
  stamp.created_at
FROM public.member_stamps AS stamp
WHERE stamp.visit_id IS NULL
ORDER BY stamp.member_id, stamp.visit_date, stamp.created_at, stamp.id;

UPDATE public.member_stamps AS stamp
SET visit_id = linked.visit_id, visit_position = linked.position
FROM (
  SELECT s.id, visit.id AS visit_id,
    row_number() OVER (PARTITION BY visit.id ORDER BY s.created_at, s.id) AS position
  FROM public.member_stamps AS s
  JOIN public.member_visits AS visit
    ON visit.member_id = s.member_id AND visit.visit_date = s.visit_date AND visit.receipt_key IS NULL
  WHERE s.visit_id IS NULL
) AS linked
WHERE stamp.id = linked.id;

ALTER TABLE public.member_stamps
  ALTER COLUMN visit_id SET NOT NULL,
  ALTER COLUMN visit_position SET NOT NULL;
CREATE INDEX member_stamps_visit_idx ON public.member_stamps (visit_id, visit_position);

COMMENT ON COLUMN public.panel_stamp_receipts.stamp_ids IS
  'DEPRECATED: kept in sync for rollout compatibility. Use list_panel_receipts() or member_stamps.visit_id.';

-- Returns the day visit of a member and creates it when missing.
CREATE FUNCTION public.member_ensure_visit(
  p_member_id uuid, p_visit_date date, p_source text, p_created_by uuid, p_created_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT visit.id INTO v_id FROM public.member_visits AS visit
  WHERE visit.member_id = p_member_id AND visit.visit_date = p_visit_date AND visit.receipt_key IS NULL;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.member_visits AS visit (member_id, visit_date, source, created_by, created_at)
  VALUES (p_member_id, p_visit_date, p_source, p_created_by, COALESCE(p_created_at, now()))
  ON CONFLICT (member_id, visit_date) WHERE receipt_key IS NULL
  DO UPDATE SET visit_date = EXCLUDED.visit_date
  RETURNING visit.id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.member_stamps_fill_visit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_visit public.member_visits;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.visit_id IS NULL THEN
      IF NEW.member_id IS NULL OR NEW.visit_date IS NULL OR NEW.created_by IS NULL THEN
        RETURN NEW; -- NOT NULL reports this.
      END IF;
      NEW.visit_id := public.member_ensure_visit(NEW.member_id, NEW.visit_date, 'admin', NEW.created_by, NEW.created_at);
      NEW.visit_position := NULL;
    END IF;
  ELSIF NEW.visit_id IS NOT DISTINCT FROM OLD.visit_id THEN
    IF NEW.visit_date = OLD.visit_date AND NEW.member_id = OLD.member_id THEN
      RETURN NEW;
    END IF;
    SELECT * INTO v_visit FROM public.member_visits AS visit WHERE visit.id = OLD.visit_id;
    -- A receipt keeps its stamps when one date is corrected, so cancelling
    -- the receipt still voids all of them.
    IF v_visit.receipt_key IS NOT NULL AND NEW.member_id = OLD.member_id THEN
      RETURN NEW;
    END IF;
    NEW.visit_id := public.member_ensure_visit(NEW.member_id, NEW.visit_date, 'correction', NEW.created_by, now());
    NEW.visit_position := NULL;
  ELSE
    IF NEW.visit_position IS NOT DISTINCT FROM OLD.visit_position THEN
      NEW.visit_position := NULL;
    END IF;
  END IF;

  SELECT * INTO v_visit FROM public.member_visits AS visit WHERE visit.id = NEW.visit_id;
  IF FOUND THEN
    IF v_visit.member_id IS DISTINCT FROM NEW.member_id THEN
      RAISE EXCEPTION 'member_visit_mismatch' USING ERRCODE = '23514';
    END IF;
    IF NEW.visit_date IS NULL THEN
      NEW.visit_date := v_visit.visit_date;
    ELSIF v_visit.receipt_key IS NULL AND NEW.visit_date <> v_visit.visit_date THEN
      RAISE EXCEPTION 'member_visit_mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.visit_position IS NULL THEN
    SELECT COALESCE(max(stamp.visit_position), 0) + 1 INTO NEW.visit_position
    FROM public.member_stamps AS stamp WHERE stamp.visit_id = NEW.visit_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER member_stamps_fill_visit_trg
  BEFORE INSERT OR UPDATE OF visit_id, visit_date, member_id ON public.member_stamps
  FOR EACH ROW EXECUTE FUNCTION public.member_stamps_fill_visit();

-- After a stamp changes visit: drop an emptied day visit, keep a receipt
-- visit's date and the legacy stamp_ids array current.
CREATE FUNCTION public.member_stamps_tidy_visit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_visit public.member_visits;
  v_ids uuid[];
  v_date date;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    IF TG_OP = 'UPDATE' AND NEW.visit_id = OLD.visit_id AND NEW.visit_date = OLD.visit_date
      AND NEW.visit_position = OLD.visit_position THEN
      RETURN NULL;
    END IF;
  END IF;

  FOR v_visit IN
    SELECT * FROM public.member_visits AS visit
    WHERE visit.id = CASE WHEN TG_OP <> 'INSERT' THEN OLD.visit_id END
       OR visit.id = CASE WHEN TG_OP <> 'DELETE' THEN NEW.visit_id END
  LOOP
    SELECT COALESCE(array_agg(stamp.id ORDER BY stamp.visit_position, stamp.created_at, stamp.id), '{}'),
           min(stamp.visit_date)
    INTO v_ids, v_date
    FROM public.member_stamps AS stamp WHERE stamp.visit_id = v_visit.id;

    IF v_visit.receipt_key IS NULL THEN
      IF cardinality(v_ids) = 0 THEN
        DELETE FROM public.member_visits AS visit WHERE visit.id = v_visit.id;
      END IF;
    ELSE
      IF v_date IS NOT NULL AND v_date <> v_visit.visit_date THEN
        UPDATE public.member_visits AS visit SET visit_date = v_date WHERE visit.id = v_visit.id;
      END IF;
      UPDATE public.panel_stamp_receipts AS receipt SET stamp_ids = v_ids
      WHERE receipt.receipt_key = v_visit.receipt_key AND receipt.stamp_ids IS DISTINCT FROM v_ids;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

GRANT UPDATE (stamp_ids) ON public.panel_stamp_receipts TO service_role;

CREATE TRIGGER member_stamps_tidy_visit_trg
  AFTER INSERT OR DELETE OR UPDATE OF visit_id, visit_date, member_id, visit_position ON public.member_stamps
  FOR EACH ROW EXECUTE FUNCTION public.member_stamps_tidy_visit();

-- panel_add_stamps stores the receipt after its stamps. This moves those
-- stamps from the day visit to the receipt's own visit.
CREATE FUNCTION public.panel_stamp_receipts_link_visit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_visit_id uuid;
BEGIN
  INSERT INTO public.member_visits (member_id, visit_date, source, receipt_key, created_by, created_at)
  VALUES (
    NEW.member_id,
    COALESCE(
      (SELECT min(stamp.visit_date) FROM public.member_stamps AS stamp
       WHERE stamp.id = ANY (NEW.stamp_ids) AND stamp.member_id = NEW.member_id),
      (NEW.created_at AT TIME ZONE 'Asia/Jakarta')::date
    ),
    'panel', NEW.receipt_key, NEW.created_by, NEW.created_at
  )
  RETURNING id INTO v_visit_id;

  UPDATE public.member_stamps AS stamp
  SET visit_id = v_visit_id, visit_position = item.position
  FROM unnest(NEW.stamp_ids) WITH ORDINALITY AS item (stamp_id, position)
  WHERE stamp.id = item.stamp_id AND stamp.member_id = NEW.member_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER panel_stamp_receipts_link_visit_trg
  AFTER INSERT ON public.panel_stamp_receipts
  FOR EACH ROW EXECUTE FUNCTION public.panel_stamp_receipts_link_visit();

-- member_add_past_stamp writes its audit row after the stamp. A visit that
-- this stamp opened is a correction.
CREATE FUNCTION public.member_stamp_audit_mark_visit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.member_visits AS visit
  SET source = 'correction'
  FROM public.member_stamps AS stamp
  WHERE stamp.id = NEW.stamp_id AND visit.id = stamp.visit_id AND visit.source = 'admin'
    AND NOT EXISTS (
      SELECT 1 FROM public.member_stamps AS other
      WHERE other.visit_id = visit.id AND other.id <> stamp.id
    );
  RETURN NULL;
END;
$$;

CREATE TRIGGER member_stamp_audit_mark_visit_trg
  AFTER INSERT ON public.member_stamp_audit
  FOR EACH ROW WHEN (NEW.action = 'add_past')
  EXECUTE FUNCTION public.member_stamp_audit_mark_visit();

-- Newest first. Voided stamps stay in the list, as they did in stamp_ids.
CREATE FUNCTION public.list_panel_receipts(p_member_id uuid, p_limit integer DEFAULT 100)
RETURNS TABLE (receipt_key text, stamp_ids uuid[], created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    visit.receipt_key,
    COALESCE(
      (
        SELECT array_agg(stamp.id ORDER BY stamp.visit_position, stamp.created_at, stamp.id)
        FROM public.member_stamps AS stamp
        WHERE stamp.visit_id = visit.id
      ),
      '{}'::uuid[]
    ),
    visit.created_at
  FROM public.member_visits AS visit
  WHERE visit.member_id = p_member_id AND visit.receipt_key IS NOT NULL
  ORDER BY visit.created_at DESC, visit.receipt_key DESC
  LIMIT GREATEST(COALESCE(p_limit, 100), 0);
$$;

-- ---------------------------------------------------------------------------
-- 8. Undone claims
-- ---------------------------------------------------------------------------

CREATE TABLE public.member_claim_voids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id uuid NOT NULL,
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  period_id uuid NOT NULL REFERENCES public.member_periods (id) ON DELETE RESTRICT,
  milestone smallint NOT NULL REFERENCES public.member_rewards (milestone) ON DELETE RESTRICT,
  reward_name text NOT NULL,
  service_id uuid REFERENCES public.services (id) ON DELETE RESTRICT,
  service_name text,
  claimed_by uuid NOT NULL,
  claimed_at timestamptz NOT NULL,
  voided_by uuid,
  voided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_claim_voids_claim_id_idx ON public.member_claim_voids (claim_id);
CREATE INDEX member_claim_voids_member_idx ON public.member_claim_voids (member_id, voided_at DESC);
CREATE INDEX member_claim_voids_period_id_idx ON public.member_claim_voids (period_id);
CREATE INDEX member_claim_voids_milestone_idx ON public.member_claim_voids (milestone);
CREATE INDEX member_claim_voids_service_id_idx ON public.member_claim_voids (service_id);
COMMENT ON TABLE public.member_claim_voids IS
  'Copy of every reward claim removed from member_reward_claims. claim_id is the id of the removed claim. voided_by is NULL only when a claim was deleted outside member_void_claim.';

CREATE FUNCTION public.member_reward_claims_record_void()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.member_claim_voids (
    claim_id, member_id, period_id, milestone, reward_name, service_id, service_name,
    claimed_by, claimed_at, voided_by
  ) VALUES (
    OLD.id, OLD.member_id, OLD.period_id, OLD.milestone, OLD.reward_name, OLD.service_id, OLD.service_name,
    OLD.claimed_by, OLD.claimed_at,
    NULLIF(current_setting('membership.voided_by', true), '')::uuid
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER member_reward_claims_record_void_trg
  AFTER DELETE ON public.member_reward_claims
  FOR EACH ROW EXECUTE FUNCTION public.member_reward_claims_record_void();

-- ---------------------------------------------------------------------------
-- 9. Actors
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_entry record;
  v_col text;
  v_args text;
BEGIN
  FOR v_entry IN
    SELECT * FROM (VALUES
      ('members', ARRAY['created_by']),
      ('member_stamps', ARRAY['created_by', 'voided_by']),
      ('member_rewards', ARRAY['updated_by']),
      ('member_reward_claims', ARRAY['claimed_by']),
      ('member_birthday_redemptions', ARRAY['redeemed_by']),
      ('member_followups', ARRAY['marked_by']),
      ('member_signup_qr', ARRAY['created_by', 'revoked_by']),
      ('member_profile_audit', ARRAY['changed_by']),
      ('member_stamp_audit', ARRAY['changed_by']),
      ('panel_stamp_receipts', ARRAY['created_by']),
      ('voucher_delivery_resends', ARRAY['requested_by']),
      ('member_visits', ARRAY['created_by']),
      ('member_claim_voids', ARRAY['claimed_by', 'voided_by'])
    ) AS entry (tbl, cols)
  LOOP
    FOREACH v_col IN ARRAY v_entry.cols LOOP
      EXECUTE format(
        'INSERT INTO public.actors (id, kind, display_name) SELECT DISTINCT t.%2$I, ''external'', ''Panel kasir'' FROM public.%1$I AS t WHERE t.%2$I IS NOT NULL ON CONFLICT (id) DO NOTHING',
        v_entry.tbl, v_col
      );
      EXECUTE format(
        'ALTER TABLE public.%1$I ADD CONSTRAINT %3$I FOREIGN KEY (%2$I) REFERENCES public.actors (id) ON DELETE RESTRICT',
        v_entry.tbl, v_col, v_entry.tbl || '_' || v_col || '_fkey'
      );
      EXECUTE format(
        'CREATE INDEX %I ON public.%I (%I) WHERE %I IS NOT NULL',
        v_entry.tbl || '_' || v_col || '_idx', v_entry.tbl, v_col, v_col
      );
    END LOOP;

    SELECT string_agg(quote_literal(c), ', ') INTO v_args FROM unnest(v_entry.cols) AS c;
    -- "_actor" sorts before the other triggers on these tables, so the actor
    -- exists before a trigger copies it to another table.
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.register_unknown_actors(%s)',
      v_entry.tbl || '_actor_trg', v_entry.tbl, v_args
    );
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 10. Existing functions, same signatures
-- ---------------------------------------------------------------------------

-- Names come from actors, so panel cashiers and removed admins show a name.
CREATE OR REPLACE FUNCTION public.get_member_summary(
  p_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  member_row public.members;
  today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  preview record;
  birthday record;
  last_row record;
  has_treatment boolean := false;
  effective smallint;
BEGIN
  SELECT *
  INTO member_row
  FROM public.members
  WHERE id = p_member_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT *
  INTO preview
  FROM public.member_preview_cycle(
    member_row.id,
    member_row.cycle_start,
    member_row.base_tier,
    today
  );

  SELECT *
  INTO birthday
  FROM public.member_nearest_birthday(member_row.birth_date, today);

  SELECT *
  INTO last_row
  FROM public.member_last_treatment(member_row.id);
  has_treatment := FOUND;

  effective := GREATEST(
    public.member_tier_from_stamps(preview.stamp_count),
    preview.base_tier
  );

  RETURN jsonb_build_object(
    'status', 'ok',
    'member', jsonb_build_object(
      'id', member_row.id,
      'name', member_row.name,
      'phone', member_row.phone,
      'birth_date', member_row.birth_date,
      'wa_consent', member_row.wa_consent,
      'member_code', member_row.member_code,
      'source', member_row.source,
      'created_at', member_row.created_at,
      'card_token', member_row.card_token
    ),
    'stamp_count', preview.stamp_count,
    'base_tier', preview.base_tier,
    'effective_tier', effective,
    'cycle_start', preview.cycle_start,
    'rolled_cycles', preview.rolled_cycles,
    'tier_before', preview.tier_before,
    'reset_on', (preview.cycle_start + interval '12 months')::date,
    'birthday', jsonb_build_object(
      'eligible', birthday.in_window AND NOT EXISTS (
        SELECT 1
        FROM public.member_birthday_redemptions AS redemption
        WHERE redemption.member_id = member_row.id
          AND redemption.birthday_year = birthday.birthday_year
      ),
      'redeemed', EXISTS (
        SELECT 1
        FROM public.member_birthday_redemptions AS redemption
        WHERE redemption.member_id = member_row.id
          AND redemption.birthday_year = birthday.birthday_year
      ),
      'occurrence', birthday.occurrence,
      'window_start', birthday.window_start,
      'window_end', birthday.window_end,
      'birthday_year', birthday.birthday_year
    ),
    'last_treatment', CASE
      WHEN NOT has_treatment THEN NULL
      ELSE jsonb_build_object(
        'date', last_row.treatment_date,
        'service_name', last_row.service_name,
        'kind', last_row.kind
      )
    END,
    'rewards', (
      SELECT COALESCE(jsonb_agg(to_jsonb(reward_row) ORDER BY reward_row.milestone), '[]'::jsonb)
      FROM (
        SELECT
          rewards.milestone,
          rewards.name,
          rewards.note,
          claim.id AS claim_id,
          claim.reward_name AS claimed_name,
          claim.service_name AS claimed_service,
          claim.claimed_at,
          actor.display_name AS claimed_by_name
        FROM public.member_rewards AS rewards
        LEFT JOIN public.member_reward_claims AS claim
          ON claim.member_id = member_row.id
          AND claim.cycle_start = preview.cycle_start
          AND claim.milestone = rewards.milestone
        LEFT JOIN public.actors AS actor
          ON actor.id = claim.claimed_by
      ) AS reward_row
    ),
    'stamps', (
      SELECT COALESCE(jsonb_agg(to_jsonb(stamp_row) ORDER BY stamp_row.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT
          stamp.id,
          stamp.visit_date,
          stamp.service_name,
          stamp.created_at,
          actor.display_name AS created_by_name
        FROM public.member_stamps AS stamp
        LEFT JOIN public.actors AS actor
          ON actor.id = stamp.created_by
        WHERE stamp.member_id = member_row.id
          AND stamp.voided_at IS NULL
        ORDER BY stamp.created_at DESC
        LIMIT 30
      ) AS stamp_row
    ),
    'claims', (
      SELECT COALESCE(jsonb_agg(to_jsonb(claim_row) ORDER BY claim_row.claimed_at DESC), '[]'::jsonb)
      FROM (
        SELECT
          claim.id,
          claim.milestone,
          claim.reward_name,
          claim.service_name,
          claim.claimed_at,
          claim.cycle_start,
          actor.display_name AS claimed_by_name
        FROM public.member_reward_claims AS claim
        LEFT JOIN public.actors AS actor
          ON actor.id = claim.claimed_by
        WHERE claim.member_id = member_row.id
        ORDER BY claim.claimed_at DESC
        LIMIT 30
      ) AS claim_row
    ),
    'birthday_redemptions', (
      SELECT COALESCE(jsonb_agg(to_jsonb(redemption_row) ORDER BY redemption_row.redeemed_at DESC), '[]'::jsonb)
      FROM (
        SELECT
          redemption.id,
          redemption.birthday_year,
          redemption.service_name,
          redemption.redeemed_at,
          actor.display_name AS redeemed_by_name
        FROM public.member_birthday_redemptions AS redemption
        LEFT JOIN public.actors AS actor
          ON actor.id = redemption.redeemed_by
        WHERE redemption.member_id = member_row.id
        ORDER BY redemption.redeemed_at DESC
        LIMIT 10
      ) AS redemption_row
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_member_stamp_history(
  p_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  member_row public.members;
  preview record;
  today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  origin date;
  v_start date;
  v_end date;
  v_steps integer := 0;
  periods jsonb := '[]'::jsonb;
BEGIN
  SELECT *
  INTO member_row
  FROM public.members
  WHERE id = p_member_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT *
  INTO preview
  FROM public.member_preview_cycle(
    member_row.id,
    member_row.cycle_start,
    member_row.base_tier,
    today
  );

  origin := LEAST(public.member_origin_cycle(member_row.id), preview.cycle_start);
  v_start := origin;
  LOOP
    v_end := (v_start + interval '12 months')::date;
    IF v_start < preview.cycle_start THEN
      v_end := LEAST(v_end, preview.cycle_start);
    END IF;

    periods := periods || jsonb_build_array(jsonb_build_object(
      'cycle_start', v_start,
      'reset_on', v_end,
      'current', v_start = preview.cycle_start,
      'stamp_count', (
        SELECT count(*)::integer
        FROM public.member_stamps AS stamp
        WHERE stamp.member_id = member_row.id
          AND stamp.cycle_start = v_start
          AND stamp.voided_at IS NULL
      ),
      'claims', (
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object('milestone', claim.milestone, 'reward_name', claim.reward_name)
            ORDER BY claim.milestone
          ),
          '[]'::jsonb
        )
        FROM public.member_reward_claims AS claim
        WHERE claim.member_id = member_row.id
          AND claim.cycle_start = v_start
      )
    ));

    EXIT WHEN v_start >= preview.cycle_start;
    v_start := (v_start + interval '12 months')::date;
    v_steps := v_steps + 1;
    IF v_steps > 200 THEN
      RAISE EXCEPTION 'member_cycle_roll_limit';
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'ok',
    'origin', origin,
    'cycle_start', preview.cycle_start,
    'reset_on', (preview.cycle_start + interval '12 months')::date,
    'today', today,
    'periods', periods,
    'stamps', (
      SELECT COALESCE(
        jsonb_agg(to_jsonb(stamp_row) ORDER BY stamp_row.visit_date DESC, stamp_row.created_at DESC),
        '[]'::jsonb
      )
      FROM (
        SELECT
          stamp.id,
          stamp.cycle_start,
          stamp.visit_date,
          stamp.service_id,
          stamp.service_name,
          stamp.created_at,
          creator.display_name AS created_by_name,
          stamp.voided_at,
          voider.display_name AS voided_by_name
        FROM public.member_stamps AS stamp
        LEFT JOIN public.actors AS creator
          ON creator.id = stamp.created_by
        LEFT JOIN public.actors AS voider
          ON voider.id = stamp.voided_by
        WHERE stamp.member_id = member_row.id
        ORDER BY stamp.visit_date DESC, stamp.created_at DESC
        LIMIT 300
      ) AS stamp_row
    ),
    'audit', (
      SELECT COALESCE(jsonb_agg(to_jsonb(audit_row) ORDER BY audit_row.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT
          audit.id,
          audit.stamp_id,
          audit.action,
          audit.old_value,
          audit.new_value,
          audit.service_name,
          audit.visit_date,
          audit.cycle_start,
          audit.reason,
          audit.details,
          audit.changed_by_email,
          audit.changed_by_role,
          -- The shared panel id of the previous app version has a generic
          -- name. The audit row holds the cashier's own name.
          CASE
            WHEN changer.kind = 'external' AND audit.changed_by_email LIKE 'panel:_%'
              THEN substr(audit.changed_by_email, 7)
            ELSE changer.display_name
          END AS changed_by_name,
          audit.created_at
        FROM public.member_stamp_audit AS audit
        LEFT JOIN public.actors AS changer
          ON changer.id = audit.changed_by
        WHERE audit.member_id = member_row.id
        ORDER BY audit.created_at DESC
        LIMIT 30
      ) AS audit_row
    )
  );
END;
$$;

-- Milestones and stages come from member_rewards and followup_stages.
CREATE OR REPLACE FUNCTION public.admin_member_list_rows()
RETURNS TABLE (
  id uuid,
  name text,
  phone text,
  effective_tier smallint,
  stamp_count integer,
  last_visit_at timestamp with time zone,
  created_at timestamp with time zone,
  next_milestone smallint,
  next_reward_name text,
  wa_consent boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH configured AS (
    SELECT reward.milestone, btrim(reward.name) AS name
    FROM public.member_rewards AS reward
    WHERE btrim(COALESCE(reward.name, '')) <> ''
  ),
  milestones AS (
    SELECT configured.milestone, configured.name
    FROM configured
    UNION ALL
    SELECT reward.milestone, NULL::text
    FROM public.member_rewards AS reward
    WHERE NOT EXISTS (SELECT 1 FROM configured)
  )
  SELECT
    member_row.id,
    member_row.name,
    member_row.phone,
    GREATEST(
      public.member_tier_from_stamps(preview.stamp_count),
      preview.base_tier
    )::smallint AS effective_tier,
    preview.stamp_count,
    last_stamp.created_at AS last_visit_at,
    member_row.created_at,
    next_reward.milestone AS next_milestone,
    next_reward.name AS next_reward_name,
    member_row.wa_consent
  FROM public.members AS member_row
  CROSS JOIN LATERAL public.member_preview_cycle(
    member_row.id,
    member_row.cycle_start,
    member_row.base_tier,
    (now() AT TIME ZONE 'Asia/Jakarta')::date
  ) AS preview
  LEFT JOIN LATERAL (
    SELECT max(stamp.created_at) AS created_at
    FROM public.member_stamps AS stamp
    WHERE stamp.member_id = member_row.id
      AND stamp.voided_at IS NULL
  ) AS last_stamp ON true
  LEFT JOIN LATERAL (
    SELECT milestones.milestone, milestones.name
    FROM milestones
    WHERE milestones.milestone > preview.stamp_count
      AND NOT EXISTS (
        SELECT 1
        FROM public.member_reward_claims AS claim
        WHERE claim.member_id = member_row.id
          AND claim.cycle_start = preview.cycle_start
          AND claim.milestone = milestones.milestone
      )
    ORDER BY milestones.milestone
    LIMIT 1
  ) AS next_reward ON true;
$$;

CREATE OR REPLACE FUNCTION public.member_reward_reached_counts()
RETURNS TABLE (
  milestone smallint,
  reached_count integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH previewed AS (
    SELECT (public.member_preview_cycle(
      member_row.id,
      member_row.cycle_start,
      member_row.base_tier,
      (now() AT TIME ZONE 'Asia/Jakarta')::date
    )).stamp_count AS stamp_count
    FROM public.members AS member_row
  ),
  milestones AS (
    SELECT reward.milestone FROM public.member_rewards AS reward
  )
  SELECT
    milestones.milestone,
    count(previewed.stamp_count)::integer AS reached_count
  FROM milestones
  LEFT JOIN previewed
    ON previewed.stamp_count >= milestones.milestone
  GROUP BY milestones.milestone
  ORDER BY milestones.milestone;
$$;

CREATE OR REPLACE FUNCTION public.member_claim_reward(
  p_member_id uuid,
  p_milestone smallint,
  p_service_name text,
  p_admin_id uuid,
  p_expected_name text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  member_row public.members;
  today date;
  stamp_count integer;
  reward_name text;
  expected text;
  inserted_id uuid;
  clean_service text := NULLIF(btrim(COALESCE(p_service_name, '')), '');
BEGIN
  IF p_milestone IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.member_rewards AS known WHERE known.milestone = p_milestone
  ) THEN
    RETURN jsonb_build_object('status', 'not_reached');
  END IF;

  member_row := public.member_roll_cycle(p_member_id);
  today := (now() AT TIME ZONE 'Asia/Jakarta')::date;

  PERFORM 1
  FROM public.member_stamps AS stamp
  WHERE stamp.member_id = member_row.id
    AND stamp.cycle_start = member_row.cycle_start
    AND stamp.voided_at IS NULL
  FOR UPDATE;

  SELECT count(*)::integer
  INTO stamp_count
  FROM public.member_stamps AS stamp
  WHERE stamp.member_id = member_row.id
    AND stamp.cycle_start = member_row.cycle_start
    AND stamp.voided_at IS NULL;

  IF stamp_count < p_milestone THEN
    RETURN jsonb_build_object('status', 'not_reached');
  END IF;

  SELECT rewards.name
  INTO reward_name
  FROM public.member_rewards AS rewards
  WHERE rewards.milestone = p_milestone;

  IF reward_name IS NULL THEN
    RETURN jsonb_build_object('status', 'not_configured');
  END IF;

  expected := NULLIF(btrim(COALESCE(p_expected_name, '')), '');
  IF expected IS NULL OR expected IS DISTINCT FROM reward_name THEN
    RETURN jsonb_build_object(
      'status', 'reward_changed',
      'reward_name', reward_name
    );
  END IF;

  BEGIN
    INSERT INTO public.member_reward_claims (
      member_id,
      cycle_start,
      milestone,
      reward_name,
      service_name,
      claimed_by
    )
    VALUES (
      member_row.id,
      member_row.cycle_start,
      p_milestone,
      reward_name,
      clean_service,
      p_admin_id
    )
    RETURNING id INTO inserted_id;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('status', 'already_claimed');
  END;

  RETURN jsonb_build_object(
    'status', 'ok',
    'claim_id', inserted_id,
    'reward_name', reward_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.member_save_rewards(
  p_admin_id uuid,
  p_rows jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  reward_row record;
  current_row public.member_rewards;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  FOR reward_row IN
    SELECT *
    FROM jsonb_to_recordset(p_rows) AS row_data(
      milestone smallint,
      name text,
      note text,
      updated_at timestamptz
    )
    ORDER BY milestone
  LOOP
    IF reward_row.milestone IS NULL THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;

    SELECT *
    INTO current_row
    FROM public.member_rewards
    WHERE member_rewards.milestone = reward_row.milestone
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;

    IF current_row.updated_at IS DISTINCT FROM reward_row.updated_at THEN
      RETURN jsonb_build_object(
        'status', 'conflict',
        'milestone', reward_row.milestone,
        'updated_at', current_row.updated_at
      );
    END IF;

    UPDATE public.member_rewards
    SET
      name = NULLIF(btrim(COALESCE(reward_row.name, '')), ''),
      note = NULLIF(btrim(COALESCE(reward_row.note, '')), ''),
      updated_by = p_admin_id,
      updated_at = now()
    WHERE member_rewards.milestone = reward_row.milestone;
  END LOOP;

  RETURN jsonb_build_object('status', 'ok');
END;
$$;

CREATE OR REPLACE FUNCTION public.member_followup_is_due(
  p_member_id uuid,
  p_stage text,
  p_anchor_date date
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  member_row public.members;
  today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  last_row record;
  day_stage text;
  birthday record;
BEGIN
  IF p_member_id IS NULL OR p_stage IS NULL OR p_anchor_date IS NULL THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.member_followups AS sent
    WHERE sent.member_id = p_member_id
      AND sent.stage = p_stage
      AND sent.anchor_date = p_anchor_date
  ) THEN
    RETURN false;
  END IF;

  SELECT *
  INTO member_row
  FROM public.members
  WHERE id = p_member_id
    AND wa_consent = true;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF p_stage = 'birthday' THEN
    SELECT *
    INTO birthday
    FROM public.member_nearest_birthday(member_row.birth_date, today);

    -- Keep a redeemed birthday in the due set so the cashier can still send
    -- a greeting. The WhatsApp copy must not offer the discount again.
    RETURN birthday.occurrence = today AND birthday.occurrence = p_anchor_date;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.followup_stages AS known
    WHERE known.stage = p_stage AND known.min_days IS NOT NULL
  ) THEN
    RETURN false;
  END IF;

  SELECT *
  INTO last_row
  FROM public.member_last_treatment(member_row.id);

  IF NOT FOUND OR last_row.treatment_date IS NULL THEN
    RETURN false;
  END IF;

  IF last_row.treatment_date <> p_anchor_date THEN
    RETURN false;
  END IF;

  day_stage := public.member_followup_stage(today - last_row.treatment_date);
  RETURN day_stage = p_stage;
END;
$$;

-- The delete trigger copies the claim to member_claim_voids.
CREATE OR REPLACE FUNCTION public.member_void_claim(
  p_claim_id uuid,
  p_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  claim_row public.member_reward_claims;
BEGIN
  SELECT *
  INTO claim_row
  FROM public.member_reward_claims
  WHERE id = p_claim_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF claim_row.claimed_at <= now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('status', 'too_late');
  END IF;

  PERFORM set_config('membership.voided_by', COALESCE(p_admin_id::text, ''), true);
  DELETE FROM public.member_reward_claims
  WHERE id = claim_row.id;
  PERFORM set_config('membership.voided_by', '', true);

  RETURN jsonb_build_object(
    'status', 'ok',
    'member_id', claim_row.member_id,
    'voided_by', p_admin_id
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. Claim and redeem with a service id
-- ---------------------------------------------------------------------------

-- Same results as member_claim_reward, plus 'invalid_service' when
-- p_service_id is unknown or inactive. p_service_name overrides the stored
-- snapshot. With p_service_id NULL the trigger resolves it from the name.
CREATE FUNCTION public.member_claim_reward_for_service(
  p_member_id uuid,
  p_milestone smallint,
  p_service_id uuid,
  p_admin_id uuid,
  p_expected_name text,
  p_service_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_name text;
  v_result jsonb;
BEGIN
  IF p_service_id IS NOT NULL THEN
    SELECT service.name INTO v_name
    FROM public.services AS service
    WHERE service.id = p_service_id AND service.is_active = true;
    IF v_name IS NULL THEN
      RETURN jsonb_build_object('status', 'invalid_service');
    END IF;
  END IF;

  PERFORM set_config('membership.service_id', COALESCE(p_service_id::text, ''), true);
  v_result := public.member_claim_reward(
    p_member_id,
    p_milestone,
    COALESCE(NULLIF(btrim(COALESCE(p_service_name, '')), ''), v_name),
    p_admin_id,
    p_expected_name
  );
  PERFORM set_config('membership.service_id', '', true);
  RETURN v_result;
END;
$$;

-- Same results as member_redeem_birthday, plus 'invalid_service'.
CREATE FUNCTION public.member_redeem_birthday_for_service(
  p_member_id uuid,
  p_service_id uuid,
  p_admin_id uuid,
  p_service_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_name text;
  v_result jsonb;
BEGIN
  IF p_service_id IS NOT NULL THEN
    SELECT service.name INTO v_name
    FROM public.services AS service
    WHERE service.id = p_service_id AND service.is_active = true;
    IF v_name IS NULL THEN
      RETURN jsonb_build_object('status', 'invalid_service');
    END IF;
  END IF;

  PERFORM set_config('membership.service_id', COALESCE(p_service_id::text, ''), true);
  v_result := public.member_redeem_birthday(
    p_member_id,
    COALESCE(NULLIF(btrim(COALESCE(p_service_name, '')), ''), v_name),
    p_admin_id
  );
  PERFORM set_config('membership.service_id', '', true);
  RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------------
-- 12. Member status and nightly maintenance
-- ---------------------------------------------------------------------------

-- member_preview_cycle keeps this correct before the nightly roll has run.
-- last_visit_at matches admin_member_list_rows().
CREATE VIEW public.member_status WITH (security_invoker = true) AS
SELECT
  member.id AS member_id,
  member.customer_id,
  member.member_code,
  member.phone,
  member.name,
  preview.cycle_start,
  preview.base_tier,
  preview.stamp_count,
  tiers.tier AS effective_tier,
  tiers.name AS tier_name,
  tiers.benefit_label,
  last_stamp.created_at AS last_visit_at
FROM public.members AS member
CROSS JOIN LATERAL public.member_preview_cycle(
  member.id,
  member.cycle_start,
  member.base_tier,
  (now() AT TIME ZONE 'Asia/Jakarta')::date
) AS preview
JOIN public.member_tiers AS tiers
  ON tiers.tier = GREATEST(public.member_tier_from_stamps(preview.stamp_count), preview.base_tier)
LEFT JOIN LATERAL (
  SELECT max(stamp.created_at) AS created_at
  FROM public.member_stamps AS stamp
  WHERE stamp.member_id = member.id AND stamp.voided_at IS NULL
) AS last_stamp ON true;

COMMENT ON VIEW public.member_status IS
  'Current period, stamp count and level of each member. last_visit_at is the time the latest open stamp was recorded.';

CREATE OR REPLACE FUNCTION public.member_nightly_maintenance()
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  member_row record;
BEGIN
  FOR member_row IN
    SELECT members.id
    FROM public.members
    WHERE (members.cycle_start + interval '12 months')::date <= today
  LOOP
    PERFORM public.member_roll_cycle(member_row.id);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 13. Access
-- ---------------------------------------------------------------------------

ALTER TABLE public.member_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followup_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_claim_voids ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.member_tiers, public.followup_stages, public.member_periods, public.member_visits, public.member_claim_voids, public.member_status FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.member_tiers, public.followup_stages, public.member_periods, public.member_visits, public.member_claim_voids TO service_role;
GRANT SELECT ON TABLE public.member_status TO service_role;

REVOKE EXECUTE ON FUNCTION
  public.members_check_birth_date(),
  public.members_link_customer(),
  public.member_resolve_service_id(text),
  public.member_fill_service_id(),
  public.member_sync_periods(uuid, boolean),
  public.member_fit_period_ends(uuid),
  public.member_ensure_period(uuid, date),
  public.member_fill_period(),
  public.members_sync_periods(),
  public.member_stamps_recompute_periods(),
  public.member_periods_sync_member(),
  public.member_ensure_visit(uuid, date, text, uuid, timestamptz),
  public.member_stamps_fill_visit(),
  public.member_stamps_tidy_visit(),
  public.panel_stamp_receipts_link_visit(),
  public.member_stamp_audit_mark_visit(),
  public.list_panel_receipts(uuid, integer),
  public.member_reward_claims_record_void(),
  public.member_claim_reward_for_service(uuid, smallint, uuid, uuid, text, text),
  public.member_redeem_birthday_for_service(uuid, uuid, uuid, text),
  public.member_nightly_maintenance()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.members_check_birth_date(),
  public.members_link_customer(),
  public.member_resolve_service_id(text),
  public.member_fill_service_id(),
  public.member_sync_periods(uuid, boolean),
  public.member_fit_period_ends(uuid),
  public.member_ensure_period(uuid, date),
  public.member_fill_period(),
  public.members_sync_periods(),
  public.member_stamps_recompute_periods(),
  public.member_periods_sync_member(),
  public.member_ensure_visit(uuid, date, text, uuid, timestamptz),
  public.member_stamps_fill_visit(),
  public.member_stamps_tidy_visit(),
  public.panel_stamp_receipts_link_visit(),
  public.member_stamp_audit_mark_visit(),
  public.list_panel_receipts(uuid, integer),
  public.member_reward_claims_record_void(),
  public.member_claim_reward_for_service(uuid, smallint, uuid, uuid, text, text),
  public.member_redeem_birthday_for_service(uuid, uuid, uuid, text),
  public.member_nightly_maintenance()
TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
