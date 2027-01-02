-- ============================================================================
-- Migration 051: Read views, reporting in Jakarta time, and descriptions
-- ============================================================================
--
-- Apply manually, in order 045-052, before deploying the app code.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

CREATE VIEW public.voucher_overview WITH (security_invoker = true) AS
SELECT v.id, v.code, v.service_id, v.service_name, v.service_duration, s.image_url,
  v.recipient_name, v.recipient_email, v.sender_name, v.sender_message,
  v.purchase_date, v.expiry_date, v.created_at,
  v.amount AS list_amount, i.final_unit_price AS paid_amount,
  v.is_redeemed, v.redeemed_at, v.session_count, v.redeemed_session_count,
  v.voided_at, v.void_reason, v.archived_at,
  public.voucher_status_at(v.is_redeemed, v.voided_at, v.expiry_date) AS status,
  v.source_order_item_id AS order_item_id, i.order_id, o.payment_order_id, o.customer_id,
  i.promotion_name
FROM public.vouchers v
JOIN public.services s ON s.id = v.service_id
LEFT JOIN public.order_items i ON i.id = v.source_order_item_id
LEFT JOIN public.orders o ON o.id = i.order_id;

CREATE VIEW public.voucher_history WITH (security_invoker = true) AS
SELECT e.id, e.seq, e.voucher_id, e.event_type, e.occurred_at, e.recorded_at, e.source,
  e.receipt_key, e.reason, e.old_expiry_date, e.new_expiry_date,
  a.display_name AS actor_name, a.kind AS actor_kind,
  s.position AS session_position, s.treatment_name
FROM public.voucher_events e
JOIN public.actors a ON a.id = e.actor_id
LEFT JOIN public.voucher_sessions s ON s.id = e.session_id;

CREATE VIEW public.order_overview WITH (security_invoker = true) AS
SELECT o.id, o.payment_order_id, o.customer_id, o.customer_name, o.customer_email, o.customer_phone,
  o.payment_status, o.subtotal_amount, o.discount_amount, o.total_amount,
  o.created_at, o.expired_at, o.archived_at,
  p.provider, p.method_group, p.method_code, p.sub_method_code,
  p.provider_order_id, p.provider_order_number, p.provider_transaction_id, p.paid_at,
  r.code_snapshot AS discount_code,
  (SELECT count(*) FROM public.order_items i WHERE i.order_id = o.id)::int AS item_count,
  (SELECT i.service_name FROM public.order_items i WHERE i.order_id = o.id ORDER BY i.sort_order LIMIT 1) AS first_service_name
FROM public.orders o
JOIN public.order_payments p ON p.order_id = o.id
LEFT JOIN public.discount_code_redemptions r ON r.order_id = o.id;

-- The catalog with the price in effect at read time.
CREATE VIEW public.service_catalog WITH (security_invoker = true) AS
SELECT s.id, s.name, s.description, s.duration, s.kind, s.image_url, s.is_active, s.created_at,
  s.base_price, e.price,
  CASE WHEN greatest(s.base_price, coalesce(s.list_price, 0)) > e.price
    THEN greatest(s.base_price, coalesce(s.list_price, 0)) END AS compare_at_price,
  p.id AS promotion_id, p.name AS promotion_name, p.ends_at AS promotion_ends_at,
  c.id AS category_id, c.slug AS category_slug, c.name AS category_name, c.is_active AS category_is_active,
  l.id AS location_id, l.name AS location_name,
  coalesce((SELECT sum(sc.quantity) FROM public.service_components sc WHERE sc.bundle_id = s.id), 1)::int AS session_count
FROM public.services s
CROSS JOIN LATERAL public.service_price_at(s.id, s.base_price, now()) e
LEFT JOIN public.promotions p ON p.id = e.promotion_id
LEFT JOIN public.service_categories c ON c.id = s.category_id
LEFT JOIN public.service_locations l ON l.id = s.location_id;

CREATE VIEW public.customer_overview WITH (security_invoker = true) AS
SELECT c.id, c.phone, c.name, c.email, c.created_at,
  coalesce(agg.order_count, 0) AS order_count,
  coalesce(agg.paid_order_count, 0) AS paid_order_count,
  coalesce(agg.total_spent, 0) AS total_spent,
  agg.last_order_at,
  m.id AS member_id, m.member_code
FROM public.customers c
LEFT JOIN LATERAL (
  SELECT count(*)::int AS order_count,
    count(*) FILTER (WHERE o.payment_status = 'COMPLETED')::int AS paid_order_count,
    sum(o.total_amount) FILTER (WHERE o.payment_status = 'COMPLETED')::bigint AS total_spent,
    max(o.created_at) AS last_order_at
  FROM public.orders o WHERE o.customer_id = c.id
) agg ON true
LEFT JOIN LATERAL (
  SELECT mm.id, mm.member_code FROM public.members mm WHERE mm.customer_id = c.id ORDER BY mm.created_at LIMIT 1
) m ON true;

CREATE FUNCTION public.get_voucher_status_counts()
RETURNS TABLE(active bigint, redeemed bigint, expired bigint, voided bigint, archived bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT count(*) FILTER (WHERE archived_at IS NULL AND status = 'ACTIVE'),
    count(*) FILTER (WHERE archived_at IS NULL AND status = 'REDEEMED'),
    count(*) FILTER (WHERE archived_at IS NULL AND status = 'EXPIRED'),
    count(*) FILTER (WHERE archived_at IS NULL AND status = 'VOIDED'),
    count(*) FILTER (WHERE archived_at IS NOT NULL)
  FROM public.voucher_overview;
$$;

-- ---------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------

-- Days follow Asia/Jakarta. Archived orders and vouchers are left out.
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_aggregates()
RETURNS TABLE(total_revenue numeric, active_vouchers bigint, redeemed_vouchers bigint, expired_vouchers bigint,
  total_orders bigint, total_vouchers bigint, total_reviews bigint, average_rating numeric,
  bucket_date date, bucket_revenue numeric, bucket_orders bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH days AS (
    SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date - (6 - d))::date AS bucket_date
    FROM generate_series(0, 6) d
  ),
  live_orders AS (SELECT * FROM public.orders WHERE archived_at IS NULL),
  order_totals AS (
    SELECT coalesce(sum(o.total_amount) FILTER (WHERE o.payment_status = 'COMPLETED'), 0)::numeric AS total_revenue,
      count(*)::bigint AS total_orders
    FROM live_orders o
  ),
  voucher_totals AS (
    SELECT c.active, c.redeemed, c.expired, c.active + c.redeemed + c.expired + c.voided AS total
    FROM public.get_voucher_status_counts() c
  ),
  review_totals AS (
    SELECT count(*)::bigint AS total_reviews, coalesce(round(avg(r.rating)::numeric, 1), 0)::numeric AS average_rating
    FROM public.reviews r
  ),
  daily AS (
    SELECT d.bucket_date, coalesce(sum(o.total_amount), 0)::numeric AS bucket_revenue, count(o.id)::bigint AS bucket_orders
    FROM days d
    LEFT JOIN live_orders o ON o.payment_status = 'COMPLETED'
      AND o.created_at >= (d.bucket_date::timestamp AT TIME ZONE 'Asia/Jakarta')
      AND o.created_at < ((d.bucket_date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
    GROUP BY d.bucket_date
  )
  SELECT ot.total_revenue, vt.active, vt.redeemed, vt.expired, ot.total_orders, vt.total,
    rt.total_reviews, rt.average_rating, daily.bucket_date, daily.bucket_revenue, daily.bucket_orders
  FROM daily CROSS JOIN order_totals ot CROSS JOIN voucher_totals vt CROSS JOIN review_totals rt
  ORDER BY daily.bucket_date;
$$;

CREATE OR REPLACE FUNCTION public.search_admin_orders(search_query text)
RETURNS SETOF public.orders LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT o.*
  FROM public.orders o
  LEFT JOIN public.order_payments p ON p.order_id = o.id
  WHERE search_query IS NOT NULL
    AND length(btrim(search_query)) BETWEEN 1 AND 100
    AND (
      public.admin_text_matches(o.customer_name, search_query)
      OR public.admin_text_matches(o.customer_email, search_query)
      OR public.admin_text_matches(o.customer_phone, search_query)
      OR public.admin_text_matches(public.normalize_admin_phone(o.customer_phone), search_query)
      OR public.admin_text_matches(o.payment_order_id, search_query)
      OR public.admin_text_matches(p.provider_transaction_id, search_query)
      OR public.admin_text_matches(p.provider_order_number, search_query)
      OR EXISTS (
        SELECT 1 FROM public.order_items i
        LEFT JOIN public.vouchers v ON v.source_order_item_id = i.id
        WHERE i.order_id = o.id
          AND (public.admin_text_matches(i.service_name, search_query)
            OR public.admin_text_matches(v.code, search_query))
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.list_admin_buyer_orders(buyer_phone text)
RETURNS SETOF public.orders LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT o.* FROM public.orders o
  JOIN public.customers c ON c.id = o.customer_id
  WHERE c.phone = public.customer_phone_key(buyer_phone)
  ORDER BY o.created_at DESC, o.id DESC;
$$;

CREATE OR REPLACE FUNCTION public.list_admin_buyers(search_query text)
RETURNS TABLE(phone text, customer_name text, customer_email text, order_count bigint, voucher_count bigint,
  last_order_at timestamptz, other_names text[])
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH grouped AS (
    SELECT o.customer_id, count(*) AS order_count, max(o.created_at) AS last_order_at,
      array_agg(DISTINCT btrim(o.customer_name)) AS names
    FROM public.orders o GROUP BY o.customer_id
  ),
  latest AS (
    SELECT DISTINCT ON (o.customer_id) o.customer_id, btrim(o.customer_name) AS customer_name, o.customer_email
    FROM public.orders o ORDER BY o.customer_id, o.created_at DESC, o.id DESC
  ),
  counts AS (
    SELECT o.customer_id, count(*) AS voucher_count
    FROM public.vouchers v
    JOIN public.order_items i ON i.id = v.source_order_item_id
    JOIN public.orders o ON o.id = i.order_id
    GROUP BY o.customer_id
  )
  SELECT c.phone, l.customer_name, l.customer_email, g.order_count, coalesce(n.voucher_count, 0), g.last_order_at,
    ARRAY(SELECT x FROM unnest(g.names) x WHERE x IS DISTINCT FROM l.customer_name ORDER BY x)
  FROM grouped g
  JOIN public.customers c ON c.id = g.customer_id
  JOIN latest l ON l.customer_id = g.customer_id
  LEFT JOIN counts n ON n.customer_id = g.customer_id
  WHERE search_query IS NULL OR length(btrim(search_query)) = 0
    OR (length(btrim(search_query)) BETWEEN 1 AND 100 AND (
      public.admin_text_matches(c.phone, search_query)
      OR public.admin_text_matches(c.name, search_query)
      OR EXISTS (
        SELECT 1 FROM public.orders o WHERE o.customer_id = c.id AND (
          public.admin_text_matches(o.customer_name, search_query)
          OR public.admin_text_matches(o.customer_email, search_query)
          OR public.admin_text_matches(o.customer_phone, search_query))
      )
      OR EXISTS (
        SELECT 1 FROM public.voucher_overview v
        WHERE v.customer_id = c.id AND public.admin_text_matches(v.code, search_query)
      )
    ))
  ORDER BY g.last_order_at DESC, c.phone;
$$;

CREATE OR REPLACE FUNCTION public.voucher_resend_begin(p_voucher_id uuid, p_order_id uuid, p_channel text, p_target_kind text, p_target_email text, p_target_phone text, p_save_as_recipient boolean, p_requested_by uuid, p_requested_by_email text, p_requested_by_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders;
  v_voucher public.vouchers;
  v_item_id uuid;
  v_recent integer;
  v_last timestamptz;
  v_retry integer;
  v_id uuid;
BEGIN
  IF p_channel NOT IN ('EMAIL', 'WHATSAPP_LINK')
    OR p_target_kind NOT IN ('RECIPIENT', 'BUYER', 'CUSTOM')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  SELECT * INTO v_voucher FROM public.vouchers WHERE id = p_voucher_id;
  IF v_order.id IS NULL OR v_voucher.id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT item.id INTO v_item_id
  FROM public.order_items AS item
  WHERE item.order_id = v_order.id AND item.id = v_voucher.source_order_item_id;
  IF v_item_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF v_order.payment_status <> 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'not_paid');
  END IF;
  IF v_voucher.is_redeemed THEN
    RETURN jsonb_build_object('status', 'redeemed');
  END IF;
  -- A voided voucher is reported as expired, which every caller handles.
  IF public.voucher_status_at(v_voucher.is_redeemed, v_voucher.voided_at, v_voucher.expiry_date) IN ('EXPIRED', 'VOIDED') THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  IF p_channel = 'EMAIL' THEN
    -- One resend decision per voucher at a time, so two clicks cannot both
    -- pass the limit.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('voucher_resend:' || v_voucher.id::text, 0)
    );

    SELECT count(*), max(resend.created_at)
    INTO v_recent, v_last
    FROM public.voucher_delivery_resends AS resend
    WHERE resend.voucher_id = v_voucher.id
      AND resend.channel = 'EMAIL'
      AND resend.created_at > now() - interval '1 hour';

    IF v_last IS NOT NULL AND v_last > now() - interval '60 seconds' THEN
      v_retry := GREATEST(1, ceil(extract(epoch FROM (v_last + interval '60 seconds' - now())))::integer);
      RETURN jsonb_build_object('status', 'cooldown', 'retry_after_seconds', v_retry);
    END IF;

    IF v_recent >= 3 THEN
      SELECT min(resend.created_at) INTO v_last
      FROM public.voucher_delivery_resends AS resend
      WHERE resend.voucher_id = v_voucher.id
        AND resend.channel = 'EMAIL'
        AND resend.created_at > now() - interval '1 hour';
      v_retry := GREATEST(1, ceil(extract(epoch FROM (v_last + interval '1 hour' - now())))::integer);
      RETURN jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', v_retry);
    END IF;
  END IF;

  INSERT INTO public.voucher_delivery_resends (
    voucher_id,
    order_id,
    order_item_id,
    channel,
    target_kind,
    target_email,
    target_phone,
    save_as_recipient,
    previous_recipient_email,
    status,
    requested_by,
    requested_by_email,
    requested_by_role,
    finished_at
  )
  VALUES (
    v_voucher.id,
    v_order.id,
    v_item_id,
    p_channel,
    p_target_kind,
    CASE WHEN p_channel = 'EMAIL' THEN p_target_email END,
    CASE WHEN p_channel = 'WHATSAPP_LINK' THEN p_target_phone END,
    p_channel = 'EMAIL' AND p_target_kind = 'CUSTOM' AND COALESCE(p_save_as_recipient, false),
    v_voucher.recipient_email,
    CASE WHEN p_channel = 'EMAIL' THEN 'PENDING' ELSE 'COPIED' END,
    p_requested_by,
    p_requested_by_email,
    p_requested_by_role,
    CASE WHEN p_channel = 'WHATSAPP_LINK' THEN now() END
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'status', 'ok',
    'resend_id', v_id,
    'order_item_id', v_item_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.voucher_resend_finish(p_resend_id uuid, p_sent boolean, p_provider_message_id text, p_error text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_row public.voucher_delivery_resends;
  v_updated boolean := false;
  v_replaced text;
BEGIN
  SELECT * INTO v_row
  FROM public.voucher_delivery_resends
  WHERE id = p_resend_id
    AND channel = 'EMAIL'
    AND status = 'PENDING'
  FOR UPDATE;

  IF v_row.id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF p_sent AND v_row.save_as_recipient THEN
    -- Read the address being replaced under the voucher lock: another resend
    -- may have changed it since this one began.
    SELECT voucher.recipient_email INTO v_replaced
    FROM public.vouchers AS voucher
    WHERE voucher.id = v_row.voucher_id
    FOR UPDATE;

    PERFORM public.set_change_context('admin', v_row.requested_by);
    UPDATE public.vouchers
    SET recipient_email = v_row.target_email
    WHERE id = v_row.voucher_id;
    v_updated := true;
  END IF;

  UPDATE public.voucher_delivery_resends
  SET status = CASE WHEN p_sent THEN 'SENT' ELSE 'FAILED' END,
      provider_message_id = left(p_provider_message_id, 200),
      error = CASE WHEN p_sent THEN NULL ELSE left(COALESCE(p_error, 'Unknown error'), 1000) END,
      recipient_email_updated = v_updated,
      previous_recipient_email = CASE WHEN v_updated THEN v_replaced ELSE previous_recipient_email END,
      finished_at = now()
  WHERE id = v_row.id;

  RETURN jsonb_build_object('status', 'ok', 'recipient_email_updated', v_updated);
END;
$function$;

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------

-- Initials follow the name, like initialsFromName in lib/utils/serviceDisplay.ts.
CREATE FUNCTION public.testimonials_fill_initials()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  SELECT coalesce(nullif(string_agg(upper(left(w, 1)), '' ORDER BY n), ''), '?') INTO NEW.initials
  FROM (
    SELECT w, row_number() OVER (ORDER BY n) AS n
    FROM (SELECT regexp_replace(part, '[^[:alpha:]]', '', 'g') AS w, n
          FROM regexp_split_to_table(NEW.name, '\s+') WITH ORDINALITY x(part, n)) parts
    WHERE w <> ''
  ) words WHERE n <= 2;
  RETURN NEW;
END;
$$;
CREATE TRIGGER testimonials_fill_initials BEFORE INSERT OR UPDATE ON public.testimonials
  FOR EACH ROW EXECUTE FUNCTION public.testimonials_fill_initials();
UPDATE public.testimonials SET name = name;

-- Typed checks for the settings that are not free text.
CREATE FUNCTION public.site_setting_value_valid(p_key text, p_value text)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF p_key = 'announcement_countdown_enabled' THEN
    RETURN p_value IN ('true', 'false');
  ELSIF p_key = 'announcement_countdown_end_at' THEN
    RETURN p_value::timestamptz IS NOT NULL;
  ELSIF p_key LIKE 'landing\_%' THEN
    RETURN jsonb_typeof(p_value::jsonb) = 'object';
  END IF;
  RETURN true;
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;
ALTER TABLE public.site_settings ADD CONSTRAINT site_settings_value_typed
  CHECK (public.site_setting_value_valid(key, value)) NOT VALID;
DO $$
BEGIN
  ALTER TABLE public.site_settings VALIDATE CONSTRAINT site_settings_value_typed;
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'site_settings_value_typed left NOT VALID';
END
$$;

-- ---------------------------------------------------------------------------
-- Descriptions
-- ---------------------------------------------------------------------------

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('actors', 'Everyone who can act on a record: admins, cashier panel users, and the system.'),
    ('admins', 'Staff accounts of the admin dashboard, one per Supabase Auth user.'),
    ('customers', 'One person per normalized phone number. Links buyers and members.'),
    ('app_settings', 'Single row of typed settings that the database enforces.'),
    ('service_categories', 'Groups used to present services on the storefront.'),
    ('service_locations', 'Floors or rooms where treatments take place.'),
    ('services', 'Sellable offers: a single treatment or a bundle of treatments.'),
    ('service_components', 'The treatments included in one bundle.'),
    ('promotions', 'Time-boxed sales campaigns.'),
    ('promotion_prices', 'Sale price of one service during one promotion.'),
    ('orders', 'One checkout by one customer. Contact columns are the details given at checkout.'),
    ('order_items', 'One voucher bought in an order, with the terms frozen at checkout.'),
    ('order_item_components', 'Bundle contents of an order item, frozen at checkout.'),
    ('order_payments', 'Gateway payment of an order.'),
    ('order_status_events', 'History of payment status changes.'),
    ('payment_providers', 'Known payment providers.'),
    ('delivery_channels', 'Known ways to deliver a voucher.'),
    ('delivery_methods', 'Delivery choices offered at checkout.'),
    ('delivery_method_channels', 'Channels used by each delivery method.'),
    ('order_status_sessions', 'Short-lived server-only sessions for public order status access; raw tokens are never stored.'),
    ('discount_codes', 'Discount codes customers can enter at checkout.'),
    ('discount_code_redemptions', 'The discount applied to an order, with its terms at checkout.'),
    ('vouchers', 'Issued vouchers and their current state.'),
    ('voucher_sessions', 'Each treatment a voucher can be redeemed for.'),
    ('voucher_events', 'Append-only history of everything that happened to a voucher.'),
    ('voucher_delivery_outbox', 'Delivery jobs per voucher and channel.'),
    ('voucher_delivery_resends', 'Voucher resends requested by staff.'),
    ('reviews', 'One customer review per redeemed voucher.'),
    ('scalev_webhook_events', 'Raw payment webhook events and their processing result.'),
    ('site_settings', 'Editable website content stored by key.'),
    ('testimonials', 'Testimonials shown on the landing page.'),
    ('members', 'Members of the loyalty program.'),
    ('member_stamps', 'Loyalty stamps earned by members.'),
    ('member_rewards', 'Reward configured for each stamp milestone.'),
    ('member_reward_claims', 'Rewards claimed by members.'),
    ('member_birthday_redemptions', 'Birthday discounts used by members, once per year.'),
    ('member_followups', 'Follow-up messages staff marked as sent.'),
    ('member_signup_qr', 'QR codes for member self sign-up.'),
    ('member_profile_audit', 'History of member profile edits.'),
    ('member_stamp_audit', 'History of stamp corrections.'),
    ('panel_stamp_receipts', 'Cashier panel receipts that earned stamps.')
  ) t(name, body) LOOP
    EXECUTE format('COMMENT ON TABLE public.%I IS %L', r.name, r.body);
  END LOOP;

  FOR r IN SELECT * FROM (VALUES
    ('services.price', 'Price in effect now (IDR). Maintained by the database from base_price and promotions.'),
    ('services.base_price', 'Regular selling price outside promotions (IDR).'),
    ('services.list_price', 'Optional reference price shown struck through (IDR).'),
    ('services.duration', 'Duration in minutes.'),
    ('services.kind', 'single treatment or bundle of service_components.'),
    ('services.active_promotion_id', 'Promotion that sets the current price. Maintained by the database.'),
    ('service_components.unit_value', 'Value of one session, used to split the bundle price.'),
    ('orders.payment_order_id', 'Public order number.'),
    ('orders.total_amount', 'Amount the customer pays (IDR).'),
    ('orders.expired_at', 'Set when an abandoned order expired. A late payment may still complete it.'),
    ('orders.archived_at', 'Set when an admin archived a paid order.'),
    ('order_items.original_unit_price', 'Selling price at checkout, before the discount code (IDR).'),
    ('order_items.final_unit_price', 'Amount paid for this item after the discount code (IDR).'),
    ('order_items.service_name', 'Service name at checkout.'),
    ('order_payments.provider_order_id', 'Primary key of the order at the provider.'),
    ('order_payments.provider_order_number', 'Human-readable order number at the provider.'),
    ('order_payments.provider_transaction_id', 'Payment transaction reference at the provider.'),
    ('order_payments.paid_at', 'When the payment was first confirmed.'),
    ('vouchers.amount', 'Face value (IDR): the selling price before any discount code.'),
    ('vouchers.source_order_item_id', 'The order item that issued this voucher. The only canonical link.'),
    ('vouchers.is_redeemed', 'True when every session is redeemed.'),
    ('vouchers.recipient_email', 'Delivery email. Null for WhatsApp-only gifts.'),
    ('voucher_sessions.receipt_key', 'Cashier panel receipt that used this session.'),
    ('members.member_code', 'Short public member code.'),
    ('members.card_token', 'Secret token in the member card URL.')
  ) t(col, body) LOOP
    EXECUTE format('COMMENT ON COLUMN public.%s IS %L', r.col, r.body);
  END LOOP;

  FOR r IN
    SELECT t.tbl, c.col, t.target FROM (VALUES
      ('orders', 'voucher_id,service_id,recipient_name,recipient_email,recipient_phone,sender_message,delivery_method,send_to', 'order_items'),
      ('orders', 'payment_method,payment_transaction_id,payment_type,payment_transaction_time,payment_link,payment_provider,scalev_order_pk,scalev_order_id,scalev_pg_reference_id,scalev_payment_method,scalev_sub_payment_method,scalev_store_unique_id,scalev_last_checked_at,scalev_raw_status,scalev_raw_payment_status,payment_provider_event_at,payment_state_version', 'order_payments'),
      ('orders', 'discount_code_id,discount_code,discount_type_snapshot,discount_value_snapshot', 'discount_code_redemptions'),
      ('order_items', 'voucher_id', 'vouchers.source_order_item_id'),
      ('order_items', 'unit_price', 'order_items.final_unit_price'),
      ('vouchers', 'source_order_id', 'vouchers.source_order_item_id'),
      ('services', 'category', 'services.category_id'),
      ('discount_codes', 'normalized_code', 'discount_codes.code'),
      ('discount_code_redemptions', 'subtotal_amount,discount_amount,final_total_amount', 'orders'),
      ('voucher_delivery_outbox', 'order_id,order_item_id', 'voucher_overview'),
      ('voucher_delivery_resends', 'order_id,order_item_id', 'voucher_overview'),
      ('testimonials', 'initials', 'the name')
    ) t(tbl, cols, target), unnest(string_to_array(t.cols, ',')) c(col)
  LOOP
    EXECUTE format('COMMENT ON COLUMN public.%I.%I IS %L', r.tbl, r.col,
      'DEPRECATED: kept in sync for rollout compatibility. Use ' || r.target || '.');
  END LOOP;
END
$$;

REVOKE ALL ON public.voucher_overview, public.voucher_history, public.order_overview,
  public.service_catalog, public.customer_overview FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.voucher_overview, public.voucher_history, public.order_overview,
  public.service_catalog, public.customer_overview TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_voucher_status_counts(), public.testimonials_fill_initials(),
  public.site_setting_value_valid(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_voucher_status_counts() TO service_role;
-- Check constraints and triggers on CMS tables run as the signed-in admin.
GRANT EXECUTE ON FUNCTION public.testimonials_fill_initials(), public.site_setting_value_valid(text, text)
  TO authenticated, service_role;

COMMIT;
