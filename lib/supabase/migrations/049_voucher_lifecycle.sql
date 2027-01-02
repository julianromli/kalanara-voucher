-- ============================================================================
-- Migration 049: Voucher lifecycle (sessions, events, void, refund, archive)
-- ============================================================================
--
-- Apply manually, in order 045-052, before deploying the app code.
--
-- voucher_sessions  One row per treatment a voucher can be redeemed for.
--                   A single treatment has one; a bundle has several.
-- voucher_events    Append-only history: issued, redeemed, restored,
--                   extended, voided, archived, unarchived, email_changed.
--
-- vouchers.is_redeemed / redeemed_at stay as the current state and mean
-- "every session is redeemed". Completing an order issues its vouchers in
-- the same transaction. Refunding an order voids its unused vouchers.
-- ============================================================================

BEGIN;

ALTER TABLE public.vouchers
  ADD COLUMN service_name text,
  ADD COLUMN service_duration integer CHECK (service_duration > 0),
  ADD COLUMN session_count smallint NOT NULL DEFAULT 1 CHECK (session_count BETWEEN 1 AND 20),
  ADD COLUMN redeemed_session_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN voided_at timestamptz,
  ADD COLUMN voided_by uuid REFERENCES public.actors (id) ON DELETE RESTRICT,
  ADD COLUMN void_reason text CHECK (void_reason IS NULL OR char_length(void_reason) <= 200),
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN archived_by uuid REFERENCES public.actors (id) ON DELETE RESTRICT,
  ADD CONSTRAINT vouchers_void_pair CHECK ((voided_at IS NULL) = (voided_by IS NULL)),
  ADD CONSTRAINT vouchers_archive_pair CHECK ((archived_at IS NULL) = (archived_by IS NULL)),
  ADD CONSTRAINT vouchers_session_progress CHECK (redeemed_session_count BETWEEN 0 AND session_count),
  ALTER COLUMN recipient_email DROP NOT NULL;

CREATE INDEX vouchers_voided_by_idx ON public.vouchers (voided_by) WHERE voided_by IS NOT NULL;
CREATE INDEX vouchers_archived_by_idx ON public.vouchers (archived_by) WHERE archived_by IS NOT NULL;

-- Backfill. amount is the price before the discount code for every voucher.
UPDATE public.vouchers v SET
  service_name = coalesce(i.service_name, s.name),
  service_duration = coalesce(i.service_duration, s.duration),
  amount = CASE WHEN i.original_unit_price > 0 THEN i.original_unit_price ELSE v.amount END,
  recipient_email = nullif(btrim(v.recipient_email), ''),
  redeemed_session_count = CASE WHEN v.is_redeemed THEN 1 ELSE 0 END
FROM public.vouchers cur
JOIN public.services s ON s.id = cur.service_id
LEFT JOIN public.order_items i ON i.id = cur.source_order_item_id
WHERE cur.id = v.id;
ALTER TABLE public.vouchers
  ALTER COLUMN service_name SET NOT NULL,
  ALTER COLUMN service_duration SET NOT NULL;

-- Voids used to overwrite expiry_date with 2000-01-01. The real expiry is
-- lost, so it is rebuilt from the default validity.
UPDATE public.vouchers SET
  voided_at = now(), voided_by = '00000000-0000-0000-0000-000000000001',
  void_reason = 'Dibatalkan sebelum riwayat voucher dicatat',
  expiry_date = purchase_date + make_interval(days => (SELECT voucher_validity_days FROM public.app_settings))
WHERE expiry_date <= purchase_date;
ALTER TABLE public.vouchers ADD CONSTRAINT vouchers_expiry_after_purchase CHECK (expiry_date > purchase_date);

ALTER TABLE public.vouchers
  DROP CONSTRAINT vouchers_source_order_item_id_fkey,
  ADD CONSTRAINT vouchers_source_order_item_id_fkey
    FOREIGN KEY (source_order_item_id) REFERENCES public.order_items (id) ON DELETE RESTRICT;
DROP INDEX IF EXISTS public.idx_vouchers_source_order_item_id_unique;
ALTER TABLE public.vouchers ADD CONSTRAINT vouchers_source_order_item_unique UNIQUE (source_order_item_id);
DROP INDEX IF EXISTS public.idx_vouchers_code;

ALTER TABLE public.reviews
  DROP CONSTRAINT reviews_voucher_id_fkey,
  ADD CONSTRAINT reviews_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.vouchers (id) ON DELETE RESTRICT;
DROP INDEX IF EXISTS public.idx_reviews_voucher_id;

CREATE TABLE public.voucher_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.vouchers (id) ON DELETE RESTRICT,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 20),
  component_id uuid REFERENCES public.services (id) ON DELETE RESTRICT,
  treatment_name text NOT NULL,
  duration integer NOT NULL CHECK (duration > 0),
  list_amount integer NOT NULL CHECK (list_amount >= 0),
  paid_amount integer CHECK (paid_amount >= 0),
  redeemed_at timestamptz,
  redeemed_by uuid REFERENCES public.actors (id) ON DELETE RESTRICT,
  receipt_key text CHECK (receipt_key IS NULL OR char_length(receipt_key) BETWEEN 1 AND 120),
  CONSTRAINT voucher_sessions_position_unique UNIQUE (voucher_id, position),
  CONSTRAINT voucher_sessions_redeem_pair CHECK ((redeemed_at IS NULL) = (redeemed_by IS NULL)),
  CONSTRAINT voucher_sessions_receipt_needs_redeem CHECK (receipt_key IS NULL OR redeemed_at IS NOT NULL)
);
CREATE UNIQUE INDEX voucher_sessions_receipt_unique ON public.voucher_sessions (voucher_id, receipt_key)
  WHERE receipt_key IS NOT NULL;
CREATE INDEX voucher_sessions_component_idx ON public.voucher_sessions (component_id) WHERE component_id IS NOT NULL;
CREATE INDEX voucher_sessions_redeemed_by_idx ON public.voucher_sessions (redeemed_by) WHERE redeemed_by IS NOT NULL;

CREATE TABLE public.voucher_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigint GENERATED ALWAYS AS IDENTITY,
  voucher_id uuid NOT NULL REFERENCES public.vouchers (id) ON DELETE RESTRICT,
  session_id uuid REFERENCES public.voucher_sessions (id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN
    ('issued', 'redeemed', 'restored', 'extended', 'voided', 'archived', 'unarchived', 'email_changed')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid NOT NULL REFERENCES public.actors (id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('admin', 'panel', 'system', 'refund', 'legacy', 'migration')),
  receipt_key text,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 200),
  old_expiry_date timestamptz,
  new_expiry_date timestamptz
);
CREATE INDEX voucher_events_voucher_idx ON public.voucher_events (voucher_id, seq DESC);
CREATE INDEX voucher_events_session_idx ON public.voucher_events (session_id) WHERE session_id IS NOT NULL;
CREATE INDEX voucher_events_actor_idx ON public.voucher_events (actor_id);

CREATE FUNCTION public.voucher_events_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'voucher_events_append_only' USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER voucher_events_append_only BEFORE UPDATE OR DELETE ON public.voucher_events
  FOR EACH ROW EXECUTE FUNCTION public.voucher_events_append_only();

-- ---------------------------------------------------------------------------
-- One definition of voucher status
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.voucher_status_at(p_is_redeemed boolean, p_voided_at timestamptz, p_expiry timestamptz, p_at timestamptz DEFAULT now())
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p_is_redeemed THEN 'REDEEMED'
    WHEN p_voided_at IS NOT NULL THEN 'VOIDED'
    WHEN p_expiry <= p_at THEN 'EXPIRED'
    ELSE 'ACTIVE'
  END;
$$;

CREATE FUNCTION public.log_voucher_event(
  p_voucher_id uuid, p_type text, p_session_id uuid DEFAULT NULL, p_at timestamptz DEFAULT now(),
  p_receipt text DEFAULT NULL, p_old_expiry timestamptz DEFAULT NULL, p_new_expiry timestamptz DEFAULT NULL
) RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.voucher_events (voucher_id, session_id, event_type, occurred_at, actor_id, source, receipt_key, reason, old_expiry_date, new_expiry_date)
  VALUES (p_voucher_id, p_session_id, p_type, coalesce(p_at, now()), public.change_actor(),
    CASE WHEN public.change_source() IN ('admin', 'panel', 'system', 'refund', 'migration') THEN public.change_source()
         WHEN public.change_source() IS NULL THEN 'legacy' ELSE 'system' END,
    p_receipt, public.change_reason(), p_old_expiry, p_new_expiry);
$$;

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------

-- Splits the voucher value over its sessions by component value. The last
-- session takes the rounding remainder.
CREATE FUNCTION public.create_voucher_sessions(p_voucher_id uuid)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v public.vouchers;
  v_paid integer;
  v_count integer;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE id = p_voucher_id;
  SELECT final_unit_price INTO v_paid FROM public.order_items WHERE id = v.source_order_item_id;

  WITH plan AS (
    SELECT c.component_id, c.treatment_name, c.duration, c.unit_value,
      row_number() OVER (ORDER BY c.sort_order, g) AS pos,
      count(*) OVER () AS total,
      sum(c.unit_value) OVER () AS weight
    FROM public.order_item_components c
    CROSS JOIN LATERAL generate_series(1, c.quantity) g
    WHERE c.order_item_id = v.source_order_item_id
  ), shares AS (
    SELECT *, floor(v.amount::numeric * unit_value / weight)::int AS l,
      floor(v_paid::numeric * unit_value / weight)::int AS p
    FROM plan
  )
  INSERT INTO public.voucher_sessions (voucher_id, position, component_id, treatment_name, duration, list_amount, paid_amount)
  SELECT v.id, pos, component_id, treatment_name, duration,
    l + CASE WHEN pos = total THEN v.amount - sum(l) OVER () ELSE 0 END,
    p + CASE WHEN pos = total THEN v_paid - sum(p) OVER () ELSE 0 END
  FROM shares;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count = 0 THEN
    INSERT INTO public.voucher_sessions (voucher_id, position, component_id, treatment_name, duration, list_amount, paid_amount, redeemed_at, redeemed_by)
    VALUES (v.id, 1, v.service_id, v.service_name, v.service_duration, v.amount, v_paid, v.redeemed_at,
      CASE WHEN v.redeemed_at IS NOT NULL THEN public.change_actor() END);
    v_count := 1;
  END IF;
  RETURN v_count;
END;
$$;

DO $$
DECLARE r record; n int;
BEGIN
  PERFORM public.set_change_context('migration');
  FOR r IN SELECT * FROM public.vouchers ORDER BY created_at LOOP
    n := public.create_voucher_sessions(r.id);
    IF n > 1 THEN
      UPDATE public.vouchers SET session_count = n WHERE id = r.id;
    END IF;
    PERFORM public.log_voucher_event(r.id, 'issued', NULL, r.purchase_date, NULL, NULL, r.expiry_date);
    IF r.is_redeemed THEN
      PERFORM public.log_voucher_event(r.id, 'redeemed', (SELECT id FROM public.voucher_sessions WHERE voucher_id = r.id), r.redeemed_at);
    END IF;
    IF r.voided_at IS NOT NULL THEN
      PERFORM public.set_change_context('migration', NULL, r.void_reason);
      PERFORM public.log_voucher_event(r.id, 'voided');
      PERFORM public.set_change_context('migration');
    END IF;
  END LOOP;
  PERFORM public.set_change_context(NULL);
END
$$;

-- ---------------------------------------------------------------------------
-- Triggers on vouchers
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.vouchers_before_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  i public.order_items;
  o public.orders;
  s public.services;
BEGIN
  IF NEW.source_order_item_id IS NOT NULL THEN
    SELECT * INTO i FROM public.order_items WHERE id = NEW.source_order_item_id;
    SELECT * INTO o FROM public.orders WHERE id = i.order_id FOR SHARE;
    IF o.payment_status IS DISTINCT FROM 'COMPLETED' THEN
      RAISE EXCEPTION 'order_not_paid' USING ERRCODE = 'check_violation';
    END IF;
    -- The item is the source of truth at issuance.
    NEW.service_id := i.service_id;
    NEW.service_name := i.service_name;
    NEW.service_duration := i.service_duration;
    NEW.recipient_name := i.recipient_name;
    NEW.sender_name := o.customer_name;
    NEW.sender_message := i.sender_message;
    NEW.amount := CASE WHEN i.original_unit_price > 0 THEN i.original_unit_price ELSE i.final_unit_price END;
    NEW.recipient_email := CASE WHEN i.send_to = 'RECIPIENT' THEN i.recipient_email ELSE o.customer_email END;
  ELSE
    SELECT * INTO s FROM public.services WHERE id = NEW.service_id;
    NEW.service_name := coalesce(NEW.service_name, s.name);
    NEW.service_duration := coalesce(NEW.service_duration, s.duration);
  END IF;
  NEW.recipient_email := nullif(btrim(NEW.recipient_email), '');
  RETURN NEW;
END;
$$;
CREATE TRIGGER vouchers_before_insert BEFORE INSERT ON public.vouchers
  FOR EACH ROW EXECUTE FUNCTION public.vouchers_before_insert();

CREATE FUNCTION public.vouchers_after_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  n int;
  v_order uuid;
BEGIN
  n := public.create_voucher_sessions(NEW.id);
  IF n > 1 THEN
    PERFORM set_config('kalanara.internal', 'on', true);
    UPDATE public.vouchers SET session_count = n WHERE id = NEW.id;
    PERFORM set_config('kalanara.internal', 'off', true);
  END IF;
  PERFORM public.log_voucher_event(NEW.id, 'issued', NULL, NEW.purchase_date, NULL, NULL, NEW.expiry_date);

  -- Superseded reverse links, for the previous deployment.
  IF NEW.source_order_item_id IS NOT NULL THEN
    UPDATE public.order_items SET voucher_id = NEW.id WHERE id = NEW.source_order_item_id RETURNING order_id INTO v_order;
    UPDATE public.orders SET voucher_id = NEW.id
    WHERE id = v_order AND voucher_id IS NULL
      AND NEW.source_order_item_id = (SELECT id FROM public.order_items WHERE order_id = v_order ORDER BY sort_order LIMIT 1);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER vouchers_after_insert AFTER INSERT ON public.vouchers
  FOR EACH ROW EXECUTE FUNCTION public.vouchers_after_insert();

-- Direct updates (the previous deployment) follow the same rules and leave
-- the same history as the functions below.
CREATE FUNCTION public.vouchers_before_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  r record;
  v_internal boolean := coalesce(current_setting('kalanara.internal', true), '') = 'on';
BEGIN
  IF NEW.source_order_item_id IS DISTINCT FROM OLD.source_order_item_id
     OR (OLD.source_order_item_id IS NOT NULL AND (NEW.amount <> OLD.amount OR NEW.service_id <> OLD.service_id)) THEN
    RAISE EXCEPTION 'voucher_terms_immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.recipient_email IS DISTINCT FROM OLD.recipient_email THEN
    IF NEW.recipient_email IS NOT NULL AND NOT public.is_valid_email(NEW.recipient_email) THEN
      RAISE EXCEPTION 'invalid_recipient_email' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM public.log_voucher_event(NEW.id, 'email_changed');
  END IF;

  IF v_internal THEN
    RETURN NEW;
  END IF;

  -- Legacy void: expiry overwritten with 2000-01-01.
  IF NEW.expiry_date IS DISTINCT FROM OLD.expiry_date AND NEW.expiry_date <= OLD.purchase_date THEN
    NEW.expiry_date := OLD.expiry_date;
    IF OLD.voided_at IS NULL AND NOT OLD.is_redeemed THEN
      NEW.voided_at := now();
      NEW.voided_by := public.change_actor();
      PERFORM public.log_voucher_event(NEW.id, 'voided');
    END IF;
  ELSIF NEW.expiry_date IS DISTINCT FROM OLD.expiry_date THEN
    IF OLD.voided_at IS NOT NULL THEN
      RAISE EXCEPTION 'voucher_voided' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM public.log_voucher_event(NEW.id, 'extended', NULL, now(), NULL, OLD.expiry_date, NEW.expiry_date);
  END IF;

  IF NEW.is_redeemed AND NOT OLD.is_redeemed THEN
    IF public.voucher_status_at(false, OLD.voided_at, OLD.expiry_date, least(coalesce(NEW.redeemed_at, now()), now())) <> 'ACTIVE' THEN
      RAISE EXCEPTION 'voucher_not_redeemable' USING ERRCODE = 'check_violation';
    END IF;
    FOR r IN UPDATE public.voucher_sessions SET redeemed_at = NEW.redeemed_at, redeemed_by = public.change_actor()
             WHERE voucher_id = NEW.id AND redeemed_at IS NULL RETURNING id LOOP
      PERFORM public.log_voucher_event(NEW.id, 'redeemed', r.id, NEW.redeemed_at);
    END LOOP;
    NEW.redeemed_session_count := NEW.session_count;
  ELSIF OLD.is_redeemed AND NOT NEW.is_redeemed THEN
    FOR r IN SELECT id, receipt_key FROM public.voucher_sessions WHERE voucher_id = NEW.id AND redeemed_at IS NOT NULL LOOP
      PERFORM public.log_voucher_event(NEW.id, 'restored', r.id, now(), r.receipt_key);
    END LOOP;
    UPDATE public.voucher_sessions SET redeemed_at = NULL, redeemed_by = NULL, receipt_key = NULL WHERE voucher_id = NEW.id;
    NEW.redeemed_session_count := 0;
  ELSIF OLD.is_redeemed AND NEW.redeemed_at IS DISTINCT FROM OLD.redeemed_at THEN
    RAISE EXCEPTION 'voucher_already_redeemed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER vouchers_before_update BEFORE UPDATE ON public.vouchers
  FOR EACH ROW EXECUTE FUNCTION public.vouchers_before_update();

CREATE FUNCTION public.vouchers_before_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'voucher_cannot_be_deleted' USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER vouchers_before_delete BEFORE DELETE ON public.vouchers
  FOR EACH ROW EXECUTE FUNCTION public.vouchers_before_delete();

CREATE FUNCTION public.sync_voucher_progress(p_voucher_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM set_config('kalanara.internal', 'on', true);
  UPDATE public.vouchers v SET
    redeemed_session_count = agg.done,
    is_redeemed = agg.done = agg.total,
    redeemed_at = CASE WHEN agg.done = agg.total THEN agg.last_at END
  FROM (
    SELECT count(*) AS total, count(redeemed_at) AS done, max(redeemed_at) AS last_at
    FROM public.voucher_sessions WHERE voucher_id = p_voucher_id
  ) agg
  WHERE v.id = p_voucher_id;
  PERFORM set_config('kalanara.internal', 'off', true);
END;
$$;

-- ---------------------------------------------------------------------------
-- Issuance
-- ---------------------------------------------------------------------------

-- KSP-YYYY-XXXXXXXX from a CSPRNG, same alphabet as lib/payment/voucher-code.ts.
CREATE OR REPLACE FUNCTION public.generate_voucher_code()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  v_year text := to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY');
  v_part text;
  v_byte int;
  v_code text;
BEGIN
  LOOP
    v_part := '';
    WHILE char_length(v_part) < 8 LOOP
      v_byte := get_byte(extensions.gen_random_bytes(1), 0);
      IF v_byte < 252 THEN -- rejection sampling keeps the draw uniform
        v_part := v_part || substr(v_alphabet, v_byte % 36 + 1, 1);
      END IF;
    END LOOP;
    v_code := 'KSP-' || v_year || '-' || v_part;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.vouchers WHERE code = v_code);
  END LOOP;
  RETURN v_code;
END;
$$;

-- Idempotent: issues the missing vouchers of a paid order and returns all.
CREATE FUNCTION public.issue_order_vouchers(p_order_id uuid)
RETURNS SETOF public.vouchers LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  o public.orders;
  i public.order_items;
  v_days int;
  v_prev_source text := public.change_source();
  v_prev_actor uuid := nullif(current_setting('kalanara.actor', true), '')::uuid;
  v_prev_reason text := public.change_reason();
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.payment_status <> 'COMPLETED' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT voucher_validity_days INTO v_days FROM public.app_settings;
  IF v_prev_source IS DISTINCT FROM 'admin' THEN
    PERFORM public.set_change_context('system');
  END IF;

  FOR i IN
    SELECT it.* FROM public.order_items it
    WHERE it.order_id = o.id AND NOT EXISTS (SELECT 1 FROM public.vouchers v WHERE v.source_order_item_id = it.id)
    ORDER BY it.sort_order
  LOOP
    INSERT INTO public.vouchers (code, source_order_item_id, service_id, recipient_name, sender_name, expiry_date, amount)
    VALUES (public.generate_voucher_code(), i.id, i.service_id, i.recipient_name, o.customer_name,
            now() + make_interval(days => v_days), i.original_unit_price);
  END LOOP;

  PERFORM public.set_change_context(v_prev_source, v_prev_actor, v_prev_reason);
  RETURN QUERY
    SELECT v.* FROM public.vouchers v JOIN public.order_items it ON it.id = v.source_order_item_id
    WHERE it.order_id = o.id ORDER BY it.sort_order;
END;
$$;

-- ---------------------------------------------------------------------------
-- Redemption and admin actions
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.voucher_progress_json(p_voucher_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'voucher_id', v.id, 'code', v.code,
    'session_count', v.session_count,
    'redeemed_session_count', v.redeemed_session_count,
    'remaining_sessions', v.session_count - v.redeemed_session_count,
    'fully_redeemed', v.is_redeemed)
  FROM public.vouchers v WHERE v.id = p_voucher_id;
$$;

-- Redeems one session: the given one, or the next unused one.
-- status: ok | replayed | not_found | session_not_found | already_redeemed | expired | voided
CREATE FUNCTION public.redeem_voucher(
  p_code text, p_actor_id uuid, p_source text DEFAULT 'admin',
  p_redeemed_at timestamptz DEFAULT NULL, p_receipt_key text DEFAULT NULL, p_session_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v public.vouchers;
  s public.voucher_sessions;
  v_at timestamptz := coalesce(p_redeemed_at, now());
  v_status text;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE code = upper(btrim(p_code)) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF p_receipt_key IS NOT NULL THEN
    SELECT * INTO s FROM public.voucher_sessions
    WHERE voucher_id = v.id AND redeemed_at IS NOT NULL
      AND (receipt_key = p_receipt_key
        OR (receipt_key IS NULL AND date_trunc('milliseconds', redeemed_at) = date_trunc('milliseconds', v_at)))
    ORDER BY receipt_key NULLS LAST LIMIT 1;
    IF FOUND THEN
      RETURN public.voucher_progress_json(v.id) || jsonb_build_object(
        'status', 'replayed', 'session_id', s.id, 'position', s.position,
        'treatment_name', s.treatment_name, 'redeemed_at', s.redeemed_at);
    END IF;
  END IF;

  IF p_session_id IS NOT NULL THEN
    SELECT * INTO s FROM public.voucher_sessions WHERE id = p_session_id AND voucher_id = v.id;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'session_not_found');
    END IF;
    IF s.redeemed_at IS NOT NULL THEN
      RETURN public.voucher_progress_json(v.id) || jsonb_build_object('status', 'already_redeemed', 'redeemed_at', s.redeemed_at);
    END IF;
  END IF;

  v_status := public.voucher_status_at(v.is_redeemed, v.voided_at, v.expiry_date, v_at);
  IF v_status = 'REDEEMED' THEN
    RETURN public.voucher_progress_json(v.id) || jsonb_build_object('status', 'already_redeemed', 'redeemed_at', v.redeemed_at);
  ELSIF v_status = 'VOIDED' THEN
    RETURN jsonb_build_object('status', 'voided');
  ELSIF v_status = 'EXPIRED' THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  IF p_session_id IS NULL THEN
    SELECT * INTO s FROM public.voucher_sessions
    WHERE voucher_id = v.id AND redeemed_at IS NULL ORDER BY position LIMIT 1;
  END IF;

  PERFORM public.set_change_context(p_source, p_actor_id);
  UPDATE public.voucher_sessions
  SET redeemed_at = v_at, redeemed_by = public.change_actor(), receipt_key = p_receipt_key
  WHERE id = s.id;
  PERFORM public.log_voucher_event(v.id, 'redeemed', s.id, v_at, p_receipt_key);
  PERFORM public.sync_voucher_progress(v.id);
  PERFORM public.set_change_context(NULL);

  RETURN public.voucher_progress_json(v.id) || jsonb_build_object(
    'status', 'ok', 'session_id', s.id, 'position', s.position,
    'treatment_name', s.treatment_name, 'redeemed_at', v_at);
END;
$$;

-- Undoes the redemption that belongs to one receipt.
-- status: ok | replayed | not_found | mismatch
CREATE FUNCTION public.restore_voucher(p_code text, p_actor_id uuid, p_redeemed_at timestamptz, p_receipt_key text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v public.vouchers;
  s public.voucher_sessions;
  v_order_status public.payment_status;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE code = upper(btrim(p_code)) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO s FROM public.voucher_sessions
  WHERE voucher_id = v.id AND redeemed_at IS NOT NULL
    AND (receipt_key = p_receipt_key
      OR (receipt_key IS NULL AND date_trunc('milliseconds', redeemed_at) = date_trunc('milliseconds', p_redeemed_at)))
  ORDER BY receipt_key NULLS LAST LIMIT 1;

  IF NOT FOUND THEN
    IF v.redeemed_session_count = 0 OR EXISTS (
      SELECT 1 FROM public.voucher_events e
      WHERE e.voucher_id = v.id AND e.event_type = 'restored' AND e.receipt_key = p_receipt_key
    ) THEN
      RETURN public.voucher_progress_json(v.id) || jsonb_build_object('status', 'replayed');
    END IF;
    RETURN jsonb_build_object('status', 'mismatch', 'redeemed_at',
      (SELECT max(redeemed_at) FROM public.voucher_sessions WHERE voucher_id = v.id));
  END IF;

  PERFORM public.set_change_context('panel', p_actor_id);
  UPDATE public.voucher_sessions SET redeemed_at = NULL, redeemed_by = NULL, receipt_key = NULL WHERE id = s.id;
  PERFORM public.log_voucher_event(v.id, 'restored', s.id, now(), p_receipt_key);
  PERFORM public.sync_voucher_progress(v.id);

  -- A session given back on a refunded order is void like the rest.
  SELECT o.payment_status INTO v_order_status
  FROM public.order_items i JOIN public.orders o ON o.id = i.order_id WHERE i.id = v.source_order_item_id;
  IF v_order_status = 'REFUNDED' AND v.voided_at IS NULL THEN
    PERFORM public.void_voucher_internal(v.id, 'refund', NULL, 'Pembayaran dikembalikan');
  END IF;
  PERFORM public.set_change_context(NULL);

  RETURN public.voucher_progress_json(v.id) || jsonb_build_object('status', 'ok', 'session_id', s.id);
END;
$$;

CREATE FUNCTION public.void_voucher_internal(p_voucher_id uuid, p_source text, p_actor_id uuid, p_reason text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM public.set_change_context(p_source, p_actor_id, nullif(btrim(p_reason), ''));
  PERFORM set_config('kalanara.internal', 'on', true);
  UPDATE public.vouchers
  SET voided_at = now(), voided_by = public.change_actor(), void_reason = public.change_reason()
  WHERE id = p_voucher_id AND voided_at IS NULL AND NOT is_redeemed;
  IF NOT FOUND THEN
    PERFORM set_config('kalanara.internal', 'off', true);
    RETURN false;
  END IF;
  PERFORM set_config('kalanara.internal', 'off', true);
  PERFORM public.log_voucher_event(p_voucher_id, 'voided');
  RETURN true;
END;
$$;

-- status: ok | not_found | already_redeemed | voided
CREATE FUNCTION public.void_voucher(p_voucher_id uuid, p_actor_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v public.vouchers;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE id = p_voucher_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF v.is_redeemed THEN RETURN jsonb_build_object('status', 'already_redeemed'); END IF;
  IF v.voided_at IS NOT NULL THEN RETURN jsonb_build_object('status', 'voided'); END IF;
  PERFORM public.void_voucher_internal(v.id, 'admin', p_actor_id, p_reason);
  PERFORM public.set_change_context(NULL);
  RETURN jsonb_build_object('status', 'ok');
END;
$$;

-- status: ok | not_found | invalid | already_redeemed | voided
CREATE FUNCTION public.extend_voucher(p_voucher_id uuid, p_days integer, p_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v public.vouchers; v_new timestamptz;
BEGIN
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v FROM public.vouchers WHERE id = p_voucher_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF v.is_redeemed THEN RETURN jsonb_build_object('status', 'already_redeemed'); END IF;
  IF v.voided_at IS NOT NULL THEN RETURN jsonb_build_object('status', 'voided'); END IF;

  v_new := v.expiry_date + make_interval(days => p_days);
  PERFORM public.set_change_context('admin', p_actor_id);
  PERFORM set_config('kalanara.internal', 'on', true);
  UPDATE public.vouchers SET expiry_date = v_new WHERE id = v.id;
  PERFORM set_config('kalanara.internal', 'off', true);
  PERFORM public.log_voucher_event(v.id, 'extended', NULL, now(), NULL, v.expiry_date, v_new);
  PERFORM public.set_change_context(NULL);
  RETURN jsonb_build_object('status', 'ok', 'expiry_date', v_new);
END;
$$;

-- Archiving hides a finished voucher from the default list.
-- status: ok | not_found | still_active
CREATE FUNCTION public.set_voucher_archived(p_voucher_id uuid, p_archived boolean, p_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v public.vouchers;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE id = p_voucher_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF (v.archived_at IS NOT NULL) = p_archived THEN RETURN jsonb_build_object('status', 'ok'); END IF;
  IF p_archived AND public.voucher_status_at(v.is_redeemed, v.voided_at, v.expiry_date) = 'ACTIVE' THEN
    RETURN jsonb_build_object('status', 'still_active');
  END IF;

  PERFORM public.set_change_context('admin', p_actor_id);
  PERFORM set_config('kalanara.internal', 'on', true);
  UPDATE public.vouchers SET
    archived_at = CASE WHEN p_archived THEN now() END,
    archived_by = CASE WHEN p_archived THEN public.change_actor() END
  WHERE id = v.id;
  PERFORM set_config('kalanara.internal', 'off', true);
  PERFORM public.log_voucher_event(v.id, CASE WHEN p_archived THEN 'archived' ELSE 'unarchived' END);
  PERFORM public.set_change_context(NULL);
  RETURN jsonb_build_object('status', 'ok');
END;
$$;

-- ---------------------------------------------------------------------------
-- Consequences of a payment status change, in the same transaction
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.orders_after_status()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  r record;
  v_source text := public.change_source();
  v_actor uuid := nullif(current_setting('kalanara.actor', true), '')::uuid;
  v_reason text := public.change_reason();
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.payment_status = OLD.payment_status THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.order_status_events (order_id, from_status, to_status, source, actor_id, reason)
  VALUES (NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.payment_status END, NEW.payment_status,
    CASE WHEN v_source IN ('gateway', 'admin', 'expiry', 'checkout', 'system') THEN v_source ELSE 'system' END,
    public.change_actor(), v_reason);

  IF TG_OP = 'INSERT' THEN
    RETURN NULL;
  END IF;

  IF NEW.payment_status = 'COMPLETED' THEN
    IF NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = NEW.id) THEN
      RAISE EXCEPTION 'order_has_no_items' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE public.discount_code_redemptions SET status = 'SUCCEEDED', redeemed_at = now()
    WHERE order_id = NEW.id AND status IN ('PENDING', 'VOID');
    PERFORM public.issue_order_vouchers(NEW.id);
  ELSIF NEW.payment_status = 'FAILED' THEN
    UPDATE public.discount_code_redemptions SET status = 'VOID', redeemed_at = NULL
    WHERE order_id = NEW.id AND status = 'PENDING';
  ELSIF NEW.payment_status = 'REFUNDED' THEN
    FOR r IN
      SELECT v.id FROM public.vouchers v JOIN public.order_items i ON i.id = v.source_order_item_id
      WHERE i.order_id = NEW.id ORDER BY v.id FOR UPDATE OF v
    LOOP
      PERFORM public.void_voucher_internal(r.id, 'refund', v_actor, coalesce(v_reason, 'Pembayaran dikembalikan'));
    END LOOP;
    PERFORM public.set_change_context(v_source, v_actor, v_reason);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER orders_after_status AFTER INSERT OR UPDATE OF payment_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_after_status();

-- Manual status change by an admin. The trigger issues or voids vouchers.
-- status: ok | not_found | transition_rejected | no_items
CREATE FUNCTION public.admin_set_order_status(p_order_id uuid, p_status public.payment_status, p_actor_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE o public.orders;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF p_status IS NULL OR p_status = o.payment_status
     OR NOT public.payment_transition_allowed(o.payment_status, p_status, o.expired_at IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'transition_rejected', 'current_status', o.payment_status);
  END IF;
  IF p_status = 'COMPLETED' AND NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = o.id) THEN
    RETURN jsonb_build_object('status', 'no_items');
  END IF;
  PERFORM public.set_change_context('admin', p_actor_id, p_reason);
  UPDATE public.orders SET payment_status = p_status WHERE id = o.id;
  PERFORM public.set_change_context(NULL);
  RETURN jsonb_build_object('status', 'ok', 'previous_status', o.payment_status, 'current_status', p_status);
END;
$$;

-- status: ok | not_found | not_paid
CREATE FUNCTION public.set_order_archived(p_order_id uuid, p_archived boolean, p_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE o public.orders;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF p_archived AND o.payment_status NOT IN ('COMPLETED', 'REFUNDED') THEN
    RETURN jsonb_build_object('status', 'not_paid');
  END IF;
  UPDATE public.orders SET
    archived_at = CASE WHEN p_archived THEN coalesce(archived_at, now()) END,
    archived_by = CASE WHEN p_archived THEN coalesce(archived_by, p_actor_id) END
  WHERE id = o.id;
  RETURN jsonb_build_object('status', 'ok');
END;
$$;

-- Only named, unpaid orders can be deleted. Same shape for the old caller.
CREATE OR REPLACE FUNCTION public.hard_delete_orders(order_ids uuid[] DEFAULT NULL)
RETURNS TABLE(success boolean, message text, deleted_order_count integer, deleted_voucher_count integer,
              deleted_review_count integer, deleted_webhook_event_count integer)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_orders int; v_events int;
BEGIN
  IF order_ids IS NULL OR cardinality(order_ids) = 0 THEN
    RETURN QUERY SELECT false, 'Pilih pembelian yang akan dihapus.'::text, 0, 0, 0, 0; RETURN;
  END IF;
  PERFORM 1 FROM public.orders WHERE id = ANY(order_ids) ORDER BY id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'Tidak ada pembelian yang dapat dihapus permanen.'::text, 0, 0, 0, 0; RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.orders WHERE id = ANY(order_ids) AND payment_status IN ('COMPLETED', 'REFUNDED')) THEN
    RETURN QUERY SELECT false, 'Pembelian yang sudah dibayar tidak bisa dihapus. Arsipkan saja.'::text, 0, 0, 0, 0; RETURN;
  END IF;
  DELETE FROM public.scalev_webhook_events WHERE order_id = ANY(order_ids);
  GET DIAGNOSTICS v_events = ROW_COUNT;
  DELETE FROM public.orders WHERE id = ANY(order_ids);
  GET DIAGNOSTICS v_orders = ROW_COUNT;
  RETURN QUERY SELECT true, 'Pembelian berhasil dihapus permanen.'::text, v_orders, 0, 0, v_events;
END;
$$;

CREATE OR REPLACE FUNCTION public.hard_delete_voucher(target_voucher_id uuid)
RETURNS TABLE(success boolean, message text, detached_order_count integer, deleted_review_count integer, deleted_voucher_count integer)
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RETURN QUERY SELECT false, 'Voucher tidak bisa dihapus permanen. Batalkan atau arsipkan voucher.'::text, 0, 0, 0;
END;
$$;

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.reviews_require_redemption()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.vouchers WHERE id = NEW.voucher_id AND redeemed_session_count > 0) THEN
    RAISE EXCEPTION 'voucher_not_redeemed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reviews_require_redemption BEFORE INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.reviews_require_redemption();
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_name_length CHECK (char_length(btrim(customer_name)) BETWEEN 1 AND 80),
  ADD CONSTRAINT reviews_comment_length CHECK (comment IS NULL OR char_length(comment) <= 1000);

-- status: ok | not_found | not_redeemed | already_reviewed | invalid
CREATE FUNCTION public.submit_voucher_review(p_code text, p_rating integer, p_comment text, p_customer_name text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v public.vouchers;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE code = upper(btrim(p_code));
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF v.redeemed_session_count = 0 THEN RETURN jsonb_build_object('status', 'not_redeemed'); END IF;
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5
     OR char_length(btrim(coalesce(p_customer_name, ''))) NOT BETWEEN 1 AND 80
     OR char_length(coalesce(p_comment, '')) > 1000 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  INSERT INTO public.reviews (voucher_id, rating, comment, customer_name)
  VALUES (v.id, p_rating, nullif(btrim(p_comment), ''), btrim(p_customer_name))
  ON CONFLICT (voucher_id) DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'already_reviewed'); END IF;
  RETURN jsonb_build_object('status', 'ok');
END;
$$;

-- ---------------------------------------------------------------------------
-- Delivery: derive the repeated keys from the voucher
-- ---------------------------------------------------------------------------

ALTER TABLE public.voucher_delivery_outbox
  ADD COLUMN delivery_channel text
    REFERENCES public.delivery_channels (code) ON DELETE RESTRICT,
  DROP CONSTRAINT voucher_delivery_outbox_voucher_id_fkey,
  ADD CONSTRAINT voucher_delivery_outbox_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.vouchers (id) ON DELETE RESTRICT;
DROP INDEX IF EXISTS public.voucher_delivery_outbox_voucher_id_idx;
CREATE UNIQUE INDEX voucher_delivery_outbox_voucher_channel_unique ON public.voucher_delivery_outbox (voucher_id, channel);

ALTER TABLE public.voucher_delivery_resends
  ADD COLUMN delivery_channel text GENERATED ALWAYS AS (CASE channel WHEN 'WHATSAPP_LINK' THEN 'WHATSAPP' ELSE channel END) STORED
    REFERENCES public.delivery_channels (code) ON DELETE RESTRICT,
  DROP CONSTRAINT voucher_delivery_resends_voucher_id_fkey,
  ADD CONSTRAINT voucher_delivery_resends_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES public.vouchers (id) ON DELETE RESTRICT;
CREATE INDEX voucher_delivery_resends_item_idx ON public.voucher_delivery_resends (order_item_id);

UPDATE public.voucher_delivery_outbox SET delivery_channel = channel::text;
ALTER TABLE public.voucher_delivery_outbox ALTER COLUMN delivery_channel SET NOT NULL;

CREATE FUNCTION public.delivery_derive_keys()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_item uuid; v_order uuid;
BEGIN
  IF TG_TABLE_NAME = 'voucher_delivery_outbox' THEN
    NEW.delivery_channel := NEW.channel::text;
  END IF;
  SELECT i.id, i.order_id INTO v_item, v_order
  FROM public.vouchers v JOIN public.order_items i ON i.id = v.source_order_item_id
  WHERE v.id = NEW.voucher_id;
  IF v_item IS NOT NULL THEN
    IF (NEW.order_id IS NOT NULL AND NEW.order_id <> v_order)
       OR (NEW.order_item_id IS NOT NULL AND NEW.order_item_id <> v_item) THEN
      RAISE EXCEPTION 'delivery_voucher_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    NEW.order_id := v_order;
    NEW.order_item_id := v_item;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER voucher_delivery_outbox_derive_keys BEFORE INSERT ON public.voucher_delivery_outbox
  FOR EACH ROW EXECUTE FUNCTION public.delivery_derive_keys();
CREATE TRIGGER voucher_delivery_resends_derive_keys BEFORE INSERT ON public.voucher_delivery_resends
  FOR EACH ROW EXECUTE FUNCTION public.delivery_derive_keys();

CREATE OR REPLACE FUNCTION public.claim_voucher_deliveries(p_order_id uuid, p_order_item_id uuid, p_voucher_id uuid, p_channels public.voucher_delivery_channel[])
RETURNS TABLE(id uuid, channel public.voucher_delivery_channel, claim_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_voucher_id IS NULL OR p_channels IS NULL OR cardinality(p_channels) = 0 OR array_position(p_channels, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Voucher delivery claim arguments must be non-null and channels non-empty';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vouchers v WHERE v.id = p_voucher_id AND v.voided_at IS NOT NULL) THEN
    RETURN;
  END IF;
  INSERT INTO public.voucher_delivery_outbox (order_id, order_item_id, voucher_id, channel)
  SELECT p_order_id, p_order_item_id, p_voucher_id, requested.channel
  FROM unnest(p_channels) AS requested(channel)
  ON CONFLICT DO NOTHING;
  RETURN QUERY
  WITH claimable AS (
    SELECT outbox.id FROM public.voucher_delivery_outbox AS outbox
    WHERE outbox.voucher_id = p_voucher_id
      AND outbox.channel = ANY(p_channels)
      AND (outbox.status = 'PENDING' OR (outbox.status = 'FAILED' AND outbox.next_attempt_at <= now())
        OR (outbox.status = 'PROCESSING' AND outbox.claimed_at < now() - INTERVAL '5 minutes'))
    ORDER BY outbox.created_at, outbox.id FOR UPDATE SKIP LOCKED
  )
  UPDATE public.voucher_delivery_outbox AS outbox
  SET status = 'PROCESSING', attempt_count = outbox.attempt_count + 1, claimed_at = now(),
      claim_token = gen_random_uuid(), updated_at = now(), last_error = NULL
  FROM claimable WHERE outbox.id = claimable.id
  RETURNING outbox.id, outbox.channel, outbox.claim_token;
END;
$$;

DO $$
DECLARE t text; f regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['voucher_sessions', 'voucher_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
  FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN (
    'voucher_events_append_only', 'voucher_status_at', 'log_voucher_event', 'create_voucher_sessions',
    'vouchers_before_insert', 'vouchers_after_insert', 'vouchers_before_update', 'vouchers_before_delete',
    'sync_voucher_progress', 'generate_voucher_code', 'issue_order_vouchers', 'voucher_progress_json',
    'redeem_voucher', 'restore_voucher', 'void_voucher_internal', 'void_voucher', 'extend_voucher',
    'set_voucher_archived', 'orders_after_status', 'admin_set_order_status', 'set_order_archived',
    'hard_delete_orders', 'hard_delete_voucher', 'reviews_require_redemption', 'submit_voucher_review',
    'delivery_derive_keys', 'claim_voucher_deliveries') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$$;

COMMIT;
