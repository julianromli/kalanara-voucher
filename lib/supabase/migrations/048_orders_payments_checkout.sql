-- ============================================================================
-- Migration 048: Orders, payments, discounts and atomic checkout
-- ============================================================================
--
-- Apply manually, in order 045-052, before deploying the app code.
--
-- order_payments          Gateway data of an order, with generic names.
-- order_status_events     Every payment status change and who made it.
-- order_item_components   Bundle contents frozen at checkout.
-- create_checkout_order   Order + items + discount in one transaction.
-- expire_stale_orders     Releases abandoned orders after 48 hours.
--
-- orders.payment_status stays the one status of an order. A trigger now
-- enforces the allowed transitions for every writer.
--
-- Rollout compatibility: the superseded columns on orders and order_items
-- stay and are kept in sync by triggers. docs/database-rollout.md lists them.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Validation tables
-- ---------------------------------------------------------------------------

CREATE TABLE public.payment_providers (
  code text PRIMARY KEY,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
INSERT INTO public.payment_providers VALUES
  ('scalev', 'Scalev', true),
  ('complimentary', 'Gratis', true),
  ('mayar', 'Mayar', false),
  ('midtrans', 'Midtrans', false);
INSERT INTO public.payment_providers (code, name, is_active)
SELECT DISTINCT payment_provider, payment_provider, false FROM public.orders
ON CONFLICT DO NOTHING;

-- One definition of delivery channels for items, the outbox and resends.
CREATE TABLE public.delivery_channels (
  code text PRIMARY KEY,
  transport text NOT NULL CHECK (transport IN ('email', 'whatsapp')),
  audience text NOT NULL CHECK (audience IN ('recipient', 'buyer')),
  label text NOT NULL
);
INSERT INTO public.delivery_channels VALUES
  ('EMAIL', 'email', 'recipient', 'Email'),
  ('WHATSAPP', 'whatsapp', 'recipient', 'WhatsApp'),
  ('EMAIL_BUYER_COPY', 'email', 'buyer', 'Salinan email untuk pembeli');

CREATE TABLE public.delivery_methods (
  code text PRIMARY KEY,
  label text NOT NULL
);
INSERT INTO public.delivery_methods VALUES
  ('EMAIL', 'Email'), ('WHATSAPP', 'WhatsApp'), ('BOTH', 'Email dan WhatsApp');

CREATE TABLE public.delivery_method_channels (
  method text NOT NULL REFERENCES public.delivery_methods (code) ON DELETE RESTRICT,
  channel text NOT NULL REFERENCES public.delivery_channels (code) ON DELETE RESTRICT,
  PRIMARY KEY (method, channel)
);
INSERT INTO public.delivery_method_channels VALUES
  ('EMAIL', 'EMAIL'), ('WHATSAPP', 'WHATSAPP'), ('BOTH', 'EMAIL'), ('BOTH', 'WHATSAPP');

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

ALTER TABLE public.orders
  ADD COLUMN expired_at timestamptz,
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN archived_by uuid REFERENCES public.actors (id) ON DELETE RESTRICT,
  ADD CONSTRAINT orders_archive_pair CHECK ((archived_at IS NULL) = (archived_by IS NULL));
CREATE INDEX orders_pending_created_idx ON public.orders (created_at) WHERE payment_status = 'PENDING';

UPDATE public.orders
SET payment_order_id = 'KSP-' || (extract(epoch FROM created_at) * 1000)::bigint || '-' || upper(substr(md5(id::text), 1, 6))
WHERE payment_order_id IS NULL;
ALTER TABLE public.orders ALTER COLUMN payment_order_id SET NOT NULL;
ALTER TABLE public.orders RENAME CONSTRAINT orders_midtrans_order_id_key TO orders_payment_order_id_key;
DROP INDEX IF EXISTS public.orders_payment_order_id_idx;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_provider_fkey
  FOREIGN KEY (payment_provider) REFERENCES public.payment_providers (code) ON DELETE RESTRICT;

CREATE TABLE public.order_payments (
  order_id uuid PRIMARY KEY REFERENCES public.orders (id) ON DELETE CASCADE,
  provider text NOT NULL REFERENCES public.payment_providers (code) ON DELETE RESTRICT,
  method_group text NOT NULL CHECK (method_group IN ('QRIS', 'E_WALLET', 'BANK_TRANSFER', 'CREDIT_CARD', 'INVOICE', 'COMPLIMENTARY', 'OTHER')),
  method_code text,
  sub_method_code text,
  provider_order_id text,
  provider_order_number text,
  provider_transaction_id text,
  provider_store_id text,
  provider_status text,
  provider_payment_status text,
  payment_url text,
  paid_at timestamptz,
  last_event_at timestamptz,
  last_checked_at timestamptz,
  state_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX order_payments_provider_order_unique
  ON public.order_payments (provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE INDEX order_payments_transaction_idx
  ON public.order_payments (provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;
CREATE INDEX order_payments_number_idx
  ON public.order_payments (provider_order_number) WHERE provider_order_number IS NOT NULL;

CREATE FUNCTION public.payment_method_group(p_provider text, p_method text, p_fallback text DEFAULT NULL)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p_provider = 'complimentary' OR m = 'complimentary' THEN 'COMPLIMENTARY'
    WHEN m = 'qris' THEN 'QRIS'
    WHEN m IN ('card', 'credit_card', 'cc') THEN 'CREDIT_CARD'
    WHEN m = 'invoice' THEN 'INVOICE'
    WHEN m = 'va' OR m LIKE 'va\_%' OR m = 'bank_transfer' THEN 'BANK_TRANSFER'
    WHEN m IN ('gopay', 'ovo', 'dana', 'shopeepay', 'linkaja', 'e_wallet') THEN 'E_WALLET'
    WHEN m IS NULL AND p_fallback IN ('CREDIT_CARD', 'BANK_TRANSFER', 'E_WALLET') THEN p_fallback
    ELSE 'OTHER'
  END
  FROM (SELECT nullif(lower(btrim(coalesce(p_method, ''))), '') AS m) s;
$$;

-- Mirrors the gateway columns of orders into order_payments. The transition
-- function still writes the orders columns, so both deployments agree.
CREATE FUNCTION public.sync_order_payment()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_method text := coalesce(nullif(NEW.scalev_payment_method, ''), nullif(NEW.payment_type, ''));
BEGIN
  IF NEW.payment_provider = 'complimentary' THEN
    v_method := 'complimentary';
  END IF;
  INSERT INTO public.order_payments AS p (
    order_id, provider, method_group, method_code, sub_method_code,
    provider_order_id, provider_order_number, provider_transaction_id, provider_store_id,
    provider_status, provider_payment_status, payment_url,
    paid_at, last_event_at, last_checked_at, state_version, created_at
  ) VALUES (
    NEW.id, NEW.payment_provider,
    public.payment_method_group(NEW.payment_provider, v_method, NEW.payment_method::text),
    v_method, NEW.scalev_sub_payment_method,
    NEW.scalev_order_pk::text, NEW.scalev_order_id,
    coalesce(NEW.scalev_pg_reference_id, NEW.payment_transaction_id), NEW.scalev_store_unique_id,
    NEW.scalev_raw_status, NEW.scalev_raw_payment_status, NEW.payment_link,
    CASE WHEN NEW.payment_status IN ('COMPLETED', 'REFUNDED')
      THEN coalesce(NEW.payment_transaction_time, NEW.payment_provider_event_at, now()) END,
    NEW.payment_provider_event_at, NEW.scalev_last_checked_at, NEW.payment_state_version, NEW.created_at
  )
  ON CONFLICT (order_id) DO UPDATE SET
    provider = EXCLUDED.provider, method_group = EXCLUDED.method_group,
    method_code = EXCLUDED.method_code, sub_method_code = EXCLUDED.sub_method_code,
    provider_order_id = EXCLUDED.provider_order_id, provider_order_number = EXCLUDED.provider_order_number,
    provider_transaction_id = EXCLUDED.provider_transaction_id, provider_store_id = EXCLUDED.provider_store_id,
    provider_status = EXCLUDED.provider_status, provider_payment_status = EXCLUDED.provider_payment_status,
    payment_url = EXCLUDED.payment_url, paid_at = coalesce(p.paid_at, EXCLUDED.paid_at),
    last_event_at = EXCLUDED.last_event_at, last_checked_at = EXCLUDED.last_checked_at,
    state_version = EXCLUDED.state_version, updated_at = now();
  RETURN NULL;
END;
$$;

INSERT INTO public.order_payments (
  order_id, provider, method_group, method_code, sub_method_code,
  provider_order_id, provider_order_number, provider_transaction_id, provider_store_id,
  provider_status, provider_payment_status, payment_url,
  paid_at, last_event_at, last_checked_at, state_version, created_at
)
SELECT id, payment_provider,
  public.payment_method_group(payment_provider, coalesce(nullif(scalev_payment_method, ''), nullif(payment_type, '')), payment_method::text),
  CASE WHEN payment_provider = 'complimentary' THEN 'complimentary'
       ELSE coalesce(nullif(scalev_payment_method, ''), nullif(payment_type, '')) END,
  scalev_sub_payment_method, scalev_order_pk::text, scalev_order_id,
  coalesce(scalev_pg_reference_id, payment_transaction_id), scalev_store_unique_id,
  scalev_raw_status, scalev_raw_payment_status, payment_link,
  CASE WHEN payment_status IN ('COMPLETED', 'REFUNDED')
    THEN coalesce(payment_transaction_time, payment_provider_event_at, created_at) END,
  payment_provider_event_at, scalev_last_checked_at, payment_state_version, created_at
FROM public.orders;

CREATE TRIGGER orders_sync_payment AFTER INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.sync_order_payment();

CREATE TABLE public.order_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  from_status public.payment_status,
  to_status public.payment_status NOT NULL,
  source text NOT NULL CHECK (source IN ('gateway', 'admin', 'expiry', 'checkout', 'system')),
  actor_id uuid NOT NULL REFERENCES public.actors (id) ON DELETE RESTRICT,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_status_events_order_idx ON public.order_status_events (order_id, created_at);
CREATE INDEX order_status_events_actor_idx ON public.order_status_events (actor_id);

-- Per-transaction context that triggers copy into event rows.
CREATE FUNCTION public.set_change_context(p_source text, p_actor_id uuid DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  SELECT set_config('kalanara.source', coalesce(p_source, ''), true),
         set_config('kalanara.actor', coalesce(p_actor_id::text, ''), true),
         set_config('kalanara.reason', coalesce(left(p_reason, 200), ''), true);
  SELECT NULL::void;
$$;

CREATE FUNCTION public.change_actor() RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(nullif(current_setting('kalanara.actor', true), '')::uuid, '00000000-0000-0000-0000-000000000001'::uuid);
$$;
CREATE FUNCTION public.change_source() RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('kalanara.source', true), '');
$$;
CREATE FUNCTION public.change_reason() RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('kalanara.reason', true), '');
$$;

CREATE FUNCTION public.payment_transition_allowed(p_from public.payment_status, p_to public.payment_status, p_expired boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p_from = p_to
    OR (p_from = 'PENDING' AND p_to IN ('COMPLETED', 'FAILED'))
    OR (p_from = 'COMPLETED' AND p_to = 'REFUNDED')
    -- A payment that arrives after the order expired still completes it.
    OR (p_from = 'FAILED' AND p_expired AND p_to = 'COMPLETED');
$$;

CREATE FUNCTION public.orders_before_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.payment_order_id := coalesce(NEW.payment_order_id,
      'KSP-' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint || '-' || upper(encode(extensions.gen_random_bytes(3), 'hex')));
  END IF;

  -- Format rules apply to new values only, so older rows stay updatable.
  IF TG_OP = 'INSERT' OR NEW.customer_phone IS DISTINCT FROM OLD.customer_phone THEN
    IF NOT public.is_valid_phone(NEW.customer_phone) THEN
      RAISE EXCEPTION 'invalid_customer_phone' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.customer_email IS DISTINCT FROM OLD.customer_email THEN
    IF NOT public.is_valid_email(NEW.customer_email) THEN
      RAISE EXCEPTION 'invalid_customer_email' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.customer_name IS DISTINCT FROM OLD.customer_name THEN
    IF char_length(btrim(coalesce(NEW.customer_name, ''))) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'invalid_customer_name' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.customer_phone IS DISTINCT FROM OLD.customer_phone THEN
    NEW.customer_id := public.ensure_customer(NEW.customer_phone, NEW.customer_name, NEW.customer_email, true);
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    IF NOT public.payment_transition_allowed(OLD.payment_status, NEW.payment_status, OLD.expired_at IS NOT NULL) THEN
      RAISE EXCEPTION 'payment_transition_rejected: % -> %', OLD.payment_status, NEW.payment_status
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.payment_status = 'COMPLETED' THEN
      NEW.expired_at := NULL;
    END IF;
    IF NEW.payment_state_version = OLD.payment_state_version THEN
      NEW.payment_state_version := OLD.payment_state_version + 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER orders_before_write BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_before_write();

CREATE FUNCTION public.orders_before_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.payment_status IN ('COMPLETED', 'REFUNDED') THEN
    RAISE EXCEPTION 'paid_order_cannot_be_deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER orders_before_delete BEFORE DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_before_delete();

-- ---------------------------------------------------------------------------
-- Discounts
-- ---------------------------------------------------------------------------

UPDATE public.discount_codes SET code = upper(btrim(code)) WHERE code <> upper(btrim(code));
ALTER TABLE public.discount_codes ADD CONSTRAINT discount_codes_code_unique UNIQUE (code);
ALTER TABLE public.discount_codes ADD CONSTRAINT discount_codes_code_canonical CHECK (code = upper(btrim(code)));

CREATE FUNCTION public.discount_codes_normalize()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.code := upper(btrim(NEW.code));
  NEW.normalized_code := NEW.code;
  RETURN NEW;
END;
$$;
CREATE TRIGGER discount_codes_normalize BEFORE INSERT OR UPDATE ON public.discount_codes
  FOR EACH ROW EXECUTE FUNCTION public.discount_codes_normalize();

ALTER TABLE public.discount_code_redemptions
  ADD COLUMN code_snapshot text,
  ADD COLUMN customer_id uuid REFERENCES public.customers (id) ON DELETE RESTRICT;

UPDATE public.discount_code_redemptions r SET
  code_snapshot = coalesce((SELECT o.discount_code FROM public.orders o WHERE o.id = r.order_id),
                           (SELECT d.code FROM public.discount_codes d WHERE d.id = r.discount_code_id), 'UNKNOWN'),
  customer_id = coalesce((SELECT o.customer_id FROM public.orders o WHERE o.id = r.order_id),
                         public.ensure_customer(r.customer_phone_normalized, 'Pelanggan', r.customer_email_normalized, false));
ALTER TABLE public.discount_code_redemptions
  ALTER COLUMN code_snapshot SET NOT NULL,
  ALTER COLUMN customer_id SET NOT NULL;
CREATE INDEX discount_redemptions_customer_idx ON public.discount_code_redemptions (customer_id);

-- An unpaid order takes its reservation with it. A used code cannot vanish.
DELETE FROM public.discount_code_redemptions WHERE order_id IS NULL AND status <> 'SUCCEEDED';
ALTER TABLE public.discount_code_redemptions
  DROP CONSTRAINT discount_code_redemptions_order_id_fkey,
  ADD CONSTRAINT discount_code_redemptions_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders (id) ON DELETE CASCADE,
  DROP CONSTRAINT discount_code_redemptions_discount_code_id_fkey,
  ADD CONSTRAINT discount_code_redemptions_discount_code_id_fkey FOREIGN KEY (discount_code_id) REFERENCES public.discount_codes (id) ON DELETE RESTRICT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.discount_code_redemptions WHERE order_id IS NULL OR discount_code_id IS NULL) THEN
    ALTER TABLE public.discount_code_redemptions
      ALTER COLUMN order_id SET NOT NULL, ALTER COLUMN discount_code_id SET NOT NULL;
  END IF;
END
$$;
ALTER TABLE public.discount_code_redemptions ADD CONSTRAINT discount_redemptions_redeemed_consistency
  CHECK ((status = 'SUCCEEDED') = (redeemed_at IS NOT NULL));

CREATE FUNCTION public.discount_redemptions_before_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.code_snapshot := coalesce(NEW.code_snapshot, (SELECT code FROM public.discount_codes WHERE id = NEW.discount_code_id));
  NEW.customer_id := coalesce(NEW.customer_id, (SELECT customer_id FROM public.orders WHERE id = NEW.order_id));
  RETURN NEW;
END;
$$;
CREATE TRIGGER discount_redemptions_before_insert BEFORE INSERT ON public.discount_code_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.discount_redemptions_before_insert();

-- The redemption is the record of an order's discount. Mirror it to the
-- superseded orders columns for the previous deployment.
CREATE FUNCTION public.discount_redemptions_mirror()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.orders SET
    discount_code_id = NEW.discount_code_id, discount_code = NEW.code_snapshot,
    discount_type_snapshot = NEW.discount_snapshot_type, discount_value_snapshot = NEW.discount_snapshot_value
  WHERE id = NEW.order_id
    AND (discount_code_id, discount_code, discount_type_snapshot, discount_value_snapshot)
      IS DISTINCT FROM (NEW.discount_code_id, NEW.code_snapshot, NEW.discount_snapshot_type, NEW.discount_snapshot_value);
  RETURN NULL;
END;
$$;
CREATE TRIGGER discount_redemptions_mirror AFTER INSERT ON public.discount_code_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.discount_redemptions_mirror();

-- Per-customer limit: the same customer, or the same email on another phone.
CREATE OR REPLACE FUNCTION public.reserve_discount_redemption(
  p_discount_code_id uuid, p_order_id uuid, p_customer_email_normalized text,
  p_customer_phone_normalized text, p_subtotal_amount integer, p_discount_amount integer,
  p_final_total_amount integer
) RETURNS TABLE(success boolean, reason text, message text, redemption_id uuid)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  d public.discount_codes;
  v_subtotal integer := greatest(0, p_subtotal_amount);
  v_discount integer;
  v_customer uuid;
  v_id uuid;
BEGIN
  SELECT * INTO d FROM public.discount_codes WHERE id = p_discount_code_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'INVALID'::text, 'Kode diskon tidak ditemukan.'::text, null::uuid; RETURN;
  END IF;
  IF NOT d.is_active THEN
    RETURN QUERY SELECT false, 'INACTIVE'::text, 'Kode diskon sedang tidak aktif.'::text, null::uuid; RETURN;
  END IF;
  IF d.starts_at IS NOT NULL AND now() < d.starts_at THEN
    RETURN QUERY SELECT false, 'NOT_STARTED'::text, 'Kode diskon belum berlaku.'::text, null::uuid; RETURN;
  END IF;
  IF d.ends_at IS NOT NULL AND now() > d.ends_at THEN
    RETURN QUERY SELECT false, 'EXPIRED'::text, 'Kode diskon sudah kedaluwarsa.'::text, null::uuid; RETURN;
  END IF;

  IF d.max_total_uses IS NOT NULL AND (
    SELECT count(*) FROM public.discount_code_redemptions r
    WHERE r.discount_code_id = d.id AND r.status IN ('PENDING', 'SUCCEEDED')
  ) >= d.max_total_uses THEN
    RETURN QUERY SELECT false, 'GLOBAL_LIMIT_REACHED'::text, 'Kuota kode diskon sudah habis.'::text, null::uuid; RETURN;
  END IF;

  SELECT o.customer_id INTO v_customer FROM public.orders o WHERE o.id = p_order_id;
  IF d.max_uses_per_customer IS NOT NULL AND (
    SELECT count(*) FROM public.discount_code_redemptions r
    WHERE r.discount_code_id = d.id AND r.status IN ('PENDING', 'SUCCEEDED')
      AND (r.customer_id = v_customer
        OR r.customer_email_normalized = p_customer_email_normalized
        OR r.customer_phone_normalized = p_customer_phone_normalized)
  ) >= d.max_uses_per_customer THEN
    RETURN QUERY SELECT false, 'CUSTOMER_LIMIT_REACHED'::text, 'Kode diskon sudah pernah dipakai untuk email atau nomor ini.'::text, null::uuid; RETURN;
  END IF;

  v_discount := least(v_subtotal, greatest(0, CASE
    WHEN d.discount_type = 'FIXED_AMOUNT' THEN round(d.discount_value)::integer
    ELSE round((v_subtotal * d.discount_value) / 100)::integer END));
  IF p_discount_amount <> v_discount OR p_final_total_amount <> v_subtotal - v_discount THEN
    RETURN QUERY SELECT false, 'INVALID'::text, 'Kode diskon berubah. Silakan coba lagi.'::text, null::uuid; RETURN;
  END IF;

  INSERT INTO public.discount_code_redemptions (
    discount_code_id, order_id, customer_email_normalized, customer_phone_normalized, status,
    discount_snapshot_type, discount_snapshot_value, subtotal_amount, discount_amount, final_total_amount
  ) VALUES (
    d.id, p_order_id, p_customer_email_normalized, p_customer_phone_normalized, 'PENDING',
    d.discount_type, d.discount_value, v_subtotal, v_discount, v_subtotal - v_discount
  ) RETURNING id INTO v_id;
  RETURN QUERY SELECT true, null::text, null::text, v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Order items
-- ---------------------------------------------------------------------------

ALTER TABLE public.order_items
  ADD COLUMN service_name text,
  ADD COLUMN service_duration integer CHECK (service_duration > 0),
  ADD COLUMN promotion_id uuid REFERENCES public.promotions (id) ON DELETE RESTRICT,
  ADD COLUMN promotion_name text;
CREATE INDEX order_items_promotion_idx ON public.order_items (promotion_id) WHERE promotion_id IS NOT NULL;

-- Legacy single-voucher orders get the one item they always described.
INSERT INTO public.order_items (
  order_id, service_id, voucher_id, unit_price, original_unit_price, discount_amount, final_unit_price,
  recipient_name, recipient_email, recipient_phone, sender_message, delivery_method, send_to, sort_order, created_at
)
SELECT o.id, o.service_id, coalesce(o.voucher_id, (SELECT v.id FROM public.vouchers v WHERE v.source_order_id = o.id)),
  o.total_amount, o.subtotal_amount, o.discount_amount, o.total_amount,
  o.recipient_name, nullif(btrim(o.recipient_email), ''), nullif(btrim(o.recipient_phone), ''), o.sender_message,
  CASE WHEN o.delivery_method IN ('EMAIL', 'WHATSAPP', 'BOTH') THEN o.delivery_method ELSE 'EMAIL' END,
  CASE WHEN o.send_to IN ('PURCHASER', 'RECIPIENT') THEN o.send_to ELSE 'PURCHASER' END,
  0, o.created_at
FROM public.orders o
WHERE o.service_id IS NOT NULL AND nullif(btrim(o.recipient_name), '') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.order_items i WHERE i.order_id = o.id);

-- One canonical link between an item and its voucher.
UPDATE public.vouchers v SET source_order_item_id = i.id
FROM public.order_items i
WHERE i.voucher_id = v.id AND v.source_order_item_id IS NULL;

-- The name at sale time was never stored. Use the cleaned catalog name.
UPDATE public.order_items i SET service_name = s.name, service_duration = s.duration
FROM public.services s WHERE s.id = i.service_id;
ALTER TABLE public.order_items
  ALTER COLUMN service_name SET NOT NULL,
  ALTER COLUMN service_duration SET NOT NULL;

WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY order_id ORDER BY sort_order, created_at, id) - 1 AS n,
    count(*) OVER (PARTITION BY order_id, sort_order) AS dup
  FROM public.order_items
)
UPDATE public.order_items i SET sort_order = numbered.n
FROM numbered WHERE numbered.id = i.id
  AND i.order_id IN (SELECT x.order_id FROM public.order_items x JOIN numbered d ON d.id = x.id WHERE d.dup > 1);
ALTER TABLE public.order_items ADD CONSTRAINT order_items_order_sort_unique UNIQUE (order_id, sort_order);

ALTER TABLE public.order_items
  DROP CONSTRAINT order_items_delivery_method_check,
  ADD CONSTRAINT order_items_delivery_method_fkey FOREIGN KEY (delivery_method) REFERENCES public.delivery_methods (code) ON DELETE RESTRICT,
  ADD CONSTRAINT order_items_contact_present CHECK (
    send_to <> 'RECIPIENT' OR (
      (delivery_method = 'WHATSAPP' OR recipient_email IS NOT NULL)
      AND (delivery_method = 'EMAIL' OR recipient_phone IS NOT NULL)
    )
  );

CREATE TABLE public.order_item_components (
  order_item_id uuid NOT NULL REFERENCES public.order_items (id) ON DELETE CASCADE,
  sort_order smallint NOT NULL,
  component_id uuid REFERENCES public.services (id) ON DELETE RESTRICT,
  treatment_name text NOT NULL,
  duration integer NOT NULL CHECK (duration > 0),
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  unit_value integer NOT NULL CHECK (unit_value > 0),
  PRIMARY KEY (order_item_id, sort_order)
);
CREATE INDEX order_item_components_component_idx ON public.order_item_components (component_id) WHERE component_id IS NOT NULL;

-- Existing bundles keep their unused sessions. Fully redeemed ones stay as
-- the single redemption they were.
INSERT INTO public.order_item_components
SELECT i.id, p.sort_order, p.component_id, p.treatment_name, p.duration, p.quantity, p.unit_value
FROM public.order_items i
JOIN public.orders o ON o.id = i.order_id
LEFT JOIN public.vouchers v ON v.source_order_item_id = i.id
CROSS JOIN LATERAL public.service_session_plan(i.service_id) p
WHERE o.payment_status IN ('PENDING', 'COMPLETED') AND NOT coalesce(v.is_redeemed, false);

CREATE FUNCTION public.order_items_before_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  s public.services;
  v_promo uuid;
BEGIN
  SELECT * INTO s FROM public.services WHERE id = NEW.service_id;
  NEW.service_name := coalesce(NEW.service_name, s.name);
  NEW.service_duration := coalesce(NEW.service_duration, s.duration);
  IF NEW.promotion_id IS NULL THEN
    SELECT e.promotion_id INTO v_promo FROM public.service_price_at(s.id, s.base_price, now()) e
    WHERE e.price = NEW.original_unit_price;
    NEW.promotion_id := v_promo;
  END IF;
  IF NEW.promotion_id IS NOT NULL AND NEW.promotion_name IS NULL THEN
    SELECT name INTO NEW.promotion_name FROM public.promotions WHERE id = NEW.promotion_id;
  END IF;

  NEW.final_unit_price := coalesce(NEW.final_unit_price, NEW.original_unit_price - NEW.discount_amount);
  NEW.unit_price := coalesce(NEW.unit_price, NEW.final_unit_price);

  NEW.recipient_email := nullif(btrim(NEW.recipient_email), '');
  NEW.recipient_phone := nullif(btrim(NEW.recipient_phone), '');
  IF char_length(btrim(coalesce(NEW.recipient_name, ''))) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'invalid_recipient_name' USING ERRCODE = 'check_violation';
  END IF;
  IF char_length(coalesce(NEW.sender_message, '')) > 1000 THEN
    RAISE EXCEPTION 'sender_message_too_long' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.recipient_email IS NOT NULL AND NOT public.is_valid_email(NEW.recipient_email) THEN
    RAISE EXCEPTION 'invalid_recipient_email' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.recipient_phone IS NOT NULL AND NOT public.is_valid_phone(NEW.recipient_phone) THEN
    IF NEW.send_to = 'RECIPIENT' AND NEW.delivery_method <> 'EMAIL' THEN
      RAISE EXCEPTION 'invalid_recipient_phone' USING ERRCODE = 'check_violation';
    END IF;
    NEW.recipient_phone := NULL; -- optional and unusable
  END IF;

  IF EXISTS (SELECT 1 FROM public.order_items WHERE order_id = NEW.order_id AND sort_order = NEW.sort_order) THEN
    SELECT max(sort_order) + 1 INTO NEW.sort_order FROM public.order_items WHERE order_id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER order_items_before_insert BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.order_items_before_insert();

CREATE FUNCTION public.order_items_after_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  INSERT INTO public.order_item_components
  SELECT NEW.id, p.sort_order, p.component_id, p.treatment_name, p.duration, p.quantity, p.unit_value
  FROM public.service_session_plan(NEW.service_id) p;
  RETURN NULL;
END;
$$;
CREATE TRIGGER order_items_after_insert AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.order_items_after_insert();

-- ---------------------------------------------------------------------------
-- Atomic checkout
-- ---------------------------------------------------------------------------

-- p_order: {customer_name, customer_email, customer_phone, public_access_token,
--           payment_method, sub_payment_method, store_id, discount_code_id,
--           subtotal_amount, discount_amount}
-- p_items: [{service_id, recipient_name, recipient_email, recipient_phone,
--            sender_message, delivery_method, send_to}]
-- Returns {status: 'ok', order_id, payment_order_id} or
-- {status: 'price_changed'|'service_unavailable'|'discount_rejected'|'invalid', ...}.
CREATE FUNCTION public.create_checkout_order(p_order jsonb, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_count int;
  v_found int;
  v_prices int[];
  v_subtotal int;
  v_discount int := coalesce((p_order->>'discount_amount')::int, 0);
  v_code uuid := nullif(p_order->>'discount_code_id', '')::uuid;
  v_method text := nullif(p_order->>'payment_method', '');
  v_order public.orders;
  v_res record;
  v_item jsonb;
  v_left int;
  v_share int;
  v_failure jsonb;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50
     OR nullif(p_order->>'public_access_token', '') IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_count := jsonb_array_length(p_items);

  SELECT array_agg(e.price ORDER BY x.n), count(e.price), coalesce(sum(e.price), 0)
  INTO v_prices, v_found, v_subtotal
  FROM jsonb_array_elements(p_items) WITH ORDINALITY x(item, n)
  LEFT JOIN public.services s ON s.id = (x.item->>'service_id')::uuid AND s.is_active
  LEFT JOIN LATERAL public.service_price_at(s.id, s.base_price, now()) e ON s.id IS NOT NULL;

  IF v_found <> v_count THEN
    RETURN jsonb_build_object('status', 'service_unavailable');
  END IF;
  IF v_subtotal <> (p_order->>'subtotal_amount')::int OR v_discount < 0 OR v_discount > v_subtotal
     OR (v_code IS NULL AND v_discount <> 0) THEN
    RETURN jsonb_build_object('status', 'price_changed', 'subtotal_amount', v_subtotal);
  END IF;

  BEGIN
    PERFORM public.set_change_context('checkout');
    INSERT INTO public.orders (
      customer_name, customer_email, customer_phone, public_access_token,
      payment_method, payment_status, payment_provider,
      subtotal_amount, discount_amount, total_amount,
      scalev_payment_method, scalev_sub_payment_method, scalev_store_unique_id
    ) VALUES (
      btrim(p_order->>'customer_name'), btrim(p_order->>'customer_email'), p_order->>'customer_phone',
      p_order->>'public_access_token',
      (CASE public.payment_method_group('scalev', v_method)
        WHEN 'CREDIT_CARD' THEN 'CREDIT_CARD'
        WHEN 'BANK_TRANSFER' THEN 'BANK_TRANSFER'
        WHEN 'INVOICE' THEN 'BANK_TRANSFER'
        WHEN 'OTHER' THEN CASE WHEN v_method IS NULL THEN 'BANK_TRANSFER' ELSE 'E_WALLET' END
        ELSE 'E_WALLET' END)::public.payment_method,
      'PENDING', 'scalev',
      v_subtotal, v_discount, v_subtotal - v_discount,
      v_method, nullif(p_order->>'sub_payment_method', ''), nullif(p_order->>'store_id', '')
    ) RETURNING * INTO v_order;

    IF v_code IS NOT NULL THEN
      SELECT * INTO v_res FROM public.reserve_discount_redemption(
        v_code, v_order.id, lower(btrim(v_order.customer_email)), v_order.customer_phone,
        v_subtotal, v_discount, v_subtotal - v_discount);
      IF NOT v_res.success THEN
        v_failure := jsonb_build_object('status', 'discount_rejected', 'reason', v_res.reason, 'message', v_res.message);
        RAISE EXCEPTION 'rollback_checkout';
      END IF;
    END IF;

    -- Proportional split; the last item takes the rounding remainder.
    v_left := v_discount;
    FOR i IN 1..v_count LOOP
      v_item := p_items -> (i - 1);
      v_share := CASE
        WHEN v_discount = 0 OR v_subtotal = 0 THEN 0
        WHEN i = v_count THEN v_left
        ELSE floor(v_discount::numeric * v_prices[i] / v_subtotal)::int END;
      v_left := v_left - v_share;
      INSERT INTO public.order_items (
        order_id, service_id, original_unit_price, discount_amount, final_unit_price, unit_price,
        recipient_name, recipient_email, recipient_phone, sender_message, delivery_method, send_to, sort_order
      ) VALUES (
        v_order.id, (v_item->>'service_id')::uuid, v_prices[i], v_share, v_prices[i] - v_share, v_prices[i] - v_share,
        btrim(v_item->>'recipient_name'), v_item->>'recipient_email', v_item->>'recipient_phone',
        nullif(v_item->>'sender_message', ''), v_item->>'delivery_method', v_item->>'send_to', i - 1
      );
    END LOOP;

    -- Superseded copy of the single item, for the previous deployment.
    IF v_count = 1 THEN
      UPDATE public.orders o SET
        service_id = it.service_id, recipient_name = it.recipient_name, recipient_email = it.recipient_email,
        recipient_phone = it.recipient_phone, sender_message = it.sender_message,
        delivery_method = it.delivery_method, send_to = it.send_to
      FROM public.order_items it WHERE o.id = v_order.id AND it.order_id = v_order.id;
    END IF;
  EXCEPTION
    WHEN raise_exception THEN
      IF v_failure IS NULL THEN RAISE; END IF;
      RETURN v_failure;
    WHEN check_violation OR foreign_key_violation OR not_null_violation THEN
      RETURN jsonb_build_object('status', 'invalid', 'reason', SQLERRM);
  END;

  PERFORM public.set_change_context(NULL);
  RETURN jsonb_build_object('status', 'ok', 'order_id', v_order.id, 'payment_order_id', v_order.payment_order_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- Payment transitions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.transition_order_payment_state(
  p_order_id uuid, p_target_status public.payment_status, p_provider text,
  p_provider_event_at timestamptz, p_provider_event_at_is_fallback boolean DEFAULT false,
  p_expected_version bigint DEFAULT NULL, p_transaction_id text DEFAULT NULL,
  p_payment_type text DEFAULT NULL, p_transaction_time timestamptz DEFAULT NULL,
  p_payment_link text DEFAULT NULL, p_scalev_order_pk text DEFAULT NULL,
  p_scalev_order_id text DEFAULT NULL, p_scalev_pg_reference_id text DEFAULT NULL,
  p_scalev_payment_method text DEFAULT NULL, p_scalev_sub_payment_method text DEFAULT NULL,
  p_scalev_store_unique_id text DEFAULT NULL, p_scalev_raw_status text DEFAULT NULL,
  p_scalev_raw_payment_status text DEFAULT NULL, p_scalev_last_checked_at timestamptz DEFAULT NULL
) RETURNS TABLE(accepted boolean, changed boolean, reason text, previous_status public.payment_status,
                current_status public.payment_status, state_version bigint)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_status public.payment_status;
  v_event_at timestamptz;
  v_version bigint;
  v_expired boolean;
  v_changed boolean;
BEGIN
  SELECT o.payment_status, o.payment_provider_event_at, o.payment_state_version, o.expired_at IS NOT NULL
  INTO v_status, v_event_at, v_version, v_expired
  FROM public.orders o WHERE o.id = p_order_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, false, 'not_found'::text, NULL::public.payment_status, NULL::public.payment_status, NULL::bigint;
    RETURN;
  END IF;
  IF p_provider_event_at IS NULL THEN
    RETURN QUERY SELECT false, false, 'missing_provider_event_at'::text, v_status, v_status, v_version;
    RETURN;
  END IF;
  IF p_expected_version IS NOT NULL AND p_expected_version <> v_version THEN
    RETURN QUERY SELECT false, false, 'version_conflict'::text, v_status, v_status, v_version;
    RETURN;
  END IF;
  IF NOT p_provider_event_at_is_fallback AND v_event_at IS NOT NULL AND p_provider_event_at < v_event_at THEN
    RETURN QUERY SELECT false, false, 'stale_provider_event'::text, v_status, v_status, v_version;
    RETURN;
  END IF;
  IF NOT public.payment_transition_allowed(v_status, p_target_status, v_expired) THEN
    RETURN QUERY SELECT false, false, 'transition_rejected'::text, v_status, v_status, v_version;
    RETURN;
  END IF;

  v_changed := p_target_status <> v_status;
  IF public.change_source() IS NULL THEN
    PERFORM public.set_change_context('gateway');
  END IF;

  UPDATE public.orders o SET
    payment_status = p_target_status,
    payment_provider = coalesce(p_provider, o.payment_provider),
    payment_provider_event_at = CASE WHEN p_provider_event_at_is_fallback THEN o.payment_provider_event_at ELSE p_provider_event_at END,
    payment_state_version = o.payment_state_version + 1,
    payment_transaction_id = coalesce(p_transaction_id, o.payment_transaction_id),
    payment_type = coalesce(p_payment_type, o.payment_type),
    payment_transaction_time = CASE WHEN p_provider_event_at_is_fallback THEN o.payment_transaction_time
                                    ELSE coalesce(p_transaction_time, o.payment_transaction_time) END,
    payment_link = coalesce(p_payment_link, o.payment_link),
    scalev_order_pk = coalesce(p_scalev_order_pk, o.scalev_order_pk),
    scalev_order_id = coalesce(p_scalev_order_id, o.scalev_order_id),
    scalev_pg_reference_id = coalesce(p_scalev_pg_reference_id, o.scalev_pg_reference_id),
    scalev_payment_method = coalesce(p_scalev_payment_method, o.scalev_payment_method),
    scalev_sub_payment_method = coalesce(p_scalev_sub_payment_method, o.scalev_sub_payment_method),
    scalev_store_unique_id = coalesce(p_scalev_store_unique_id, o.scalev_store_unique_id),
    scalev_raw_status = coalesce(p_scalev_raw_status, o.scalev_raw_status),
    scalev_raw_payment_status = coalesce(p_scalev_raw_payment_status, o.scalev_raw_payment_status),
    scalev_last_checked_at = coalesce(p_scalev_last_checked_at, o.scalev_last_checked_at)
  WHERE o.id = p_order_id
  RETURNING o.payment_state_version INTO v_version;

  RETURN QUERY SELECT true, v_changed, CASE WHEN v_changed THEN 'applied' ELSE 'idempotent' END,
    v_status, p_target_status, v_version;
END;
$$;

-- Abandoned checkouts: mark failed and release the discount. expired_at
-- keeps the door open for a late payment.
CREATE FUNCTION public.expire_stale_orders()
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_hours int;
  v_count int;
BEGIN
  SELECT pending_order_expiry_hours INTO v_hours FROM public.app_settings;
  PERFORM public.set_change_context('expiry', NULL, 'Pembayaran tidak diterima dalam ' || v_hours || ' jam');
  WITH stale AS (
    SELECT id FROM public.orders
    WHERE payment_status = 'PENDING' AND created_at < now() - make_interval(hours => v_hours)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.orders o SET payment_status = 'FAILED', expired_at = now()
  FROM stale WHERE o.id = stale.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM public.set_change_context(NULL);
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- Webhook events
-- ---------------------------------------------------------------------------

ALTER TABLE public.scalev_webhook_events
  ALTER COLUMN created_at SET DEFAULT now(),
  ADD CONSTRAINT scalev_webhook_events_status_known
    CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  ADD CONSTRAINT scalev_webhook_events_provider_fkey
    FOREIGN KEY (provider) REFERENCES public.payment_providers (code) ON DELETE RESTRICT;

DO $$
DECLARE t text; f regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['payment_providers', 'delivery_channels', 'delivery_methods', 'delivery_method_channels',
    'order_payments', 'order_status_events', 'order_item_components'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
  FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN (
    'payment_method_group', 'sync_order_payment', 'set_change_context', 'change_actor', 'change_source',
    'change_reason', 'payment_transition_allowed', 'orders_before_write', 'orders_before_delete',
    'discount_codes_normalize', 'discount_redemptions_before_insert', 'discount_redemptions_mirror',
    'reserve_discount_redemption', 'order_items_before_insert', 'order_items_after_insert',
    'create_checkout_order', 'transition_order_payment_state', 'expire_stale_orders') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$$;

COMMIT;
