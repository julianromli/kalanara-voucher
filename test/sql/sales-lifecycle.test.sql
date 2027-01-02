-- Contract test for migrations 045-051. Runs in a transaction and rolls back.
\set ON_ERROR_STOP on
BEGIN;

-- Access
DO $$
BEGIN
  ASSERT NOT has_table_privilege('authenticated', 'public.admins', 'INSERT'), 'admins insertable';
  ASSERT NOT has_table_privilege('authenticated', 'public.admins', 'UPDATE'), 'admins updatable';
  ASSERT has_table_privilege('authenticated', 'public.admins', 'SELECT'), 'admins unreadable';
  ASSERT NOT has_table_privilege('authenticated', 'public.orders', 'UPDATE'), 'orders updatable';
  ASSERT NOT has_table_privilege('anon', 'public.voucher_overview', 'SELECT'), 'view exposed';
  ASSERT NOT has_function_privilege('anon', 'public.create_checkout_order(jsonb, jsonb)', 'EXECUTE'), 'checkout exposed';
  ASSERT NOT has_function_privilege('authenticated', 'public.hard_delete_voucher(uuid)', 'EXECUTE'), 'delete exposed';
END $$;

INSERT INTO auth.users (id, email) VALUES ('a0000000-0000-0000-0000-000000000001', 'boss@example.com');
INSERT INTO public.admins (id, email, name, role) VALUES ('a0000000-0000-0000-0000-000000000001', 'boss@example.com', 'Boss', 'SUPER_ADMIN');

CREATE FUNCTION pg_temp.checkout(p_services uuid[], p_subtotal int, p_code uuid DEFAULT NULL, p_discount int DEFAULT 0, p_phone text DEFAULT '6281200001111')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.create_checkout_order(
    jsonb_build_object('customer_name', 'Sari', 'customer_email', 'sari@example.com', 'customer_phone', p_phone,
      'public_access_token', gen_random_uuid()::text, 'payment_method', 'qris', 'store_id', 'store_1',
      'discount_code_id', p_code, 'subtotal_amount', p_subtotal, 'discount_amount', p_discount),
    (SELECT jsonb_agg(jsonb_build_object('service_id', s, 'recipient_name', 'Sari', 'delivery_method', 'EMAIL', 'send_to', 'PURCHASER')) FROM unnest(p_services) s));
$$;
CREATE FUNCTION pg_temp.pay(p_order uuid, p_status public.payment_status DEFAULT 'COMPLETED') RETURNS boolean LANGUAGE sql AS $$
  SELECT accepted FROM public.transition_order_payment_state(p_order, p_status, 'scalev', clock_timestamp(), false, NULL, 'tx-' || p_order, 'qris', now());
$$;

SET LOCAL ROLE service_role; -- pragma: allowlist secret

DO $$
DECLARE
  boss uuid := 'a0000000-0000-0000-0000-000000000001';
  s1 uuid := '51000000-0000-0000-0000-000000000001';
  s2 uuid := '51000000-0000-0000-0000-000000000002';
  b1 uuid := '51000000-0000-0000-0000-000000000003';
  promo uuid; dc uuid; o uuid; o2 uuid; r jsonb; v public.vouchers; v2 public.vouchers; n int; cashier uuid;
BEGIN
  ASSERT (SELECT kind FROM public.actors WHERE id = boss) = 'admin', 'admin actor';
  cashier := public.ensure_panel_actor(gen_random_uuid(), 'Rina', 'cashier');

  INSERT INTO public.services (id, name, duration, price) VALUES (s1, 'Uji Satu', 60, 200000), (s2, 'Uji Dua', 90, 300000), (b1, 'Uji Paket', 90, 600000);
  ASSERT (SELECT base_price = 200000 AND category_id IS NOT NULL FROM public.services WHERE id = s1), 'defaults';

  -- Promotions
  promo := public.save_promotion(NULL, 'Promo Uji', now() - interval '1 hour', now() + interval '1 day', true,
    jsonb_build_array(jsonb_build_object('service_id', s1, 'sale_price', 180000)), boss);
  ASSERT (SELECT price = 180000 AND active_promotion_id = promo FROM public.services WHERE id = s1), 'promo applied';
  ASSERT (SELECT compare_at_price FROM public.service_catalog WHERE id = s1) = 200000, 'compare at';
  BEGIN
    PERFORM public.save_promotion(NULL, 'Bad', now(), now() + interval '1 day', true,
      jsonb_build_array(jsonb_build_object('service_id', s1, 'sale_price', 250000)), boss);
    ASSERT false, 'sale above base accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Bundles
  PERFORM public.save_service_components(b1, jsonb_build_array(
    jsonb_build_object('component_id', s1, 'quantity', 2), jsonb_build_object('component_id', s2, 'quantity', 1)));
  ASSERT (SELECT kind FROM public.services WHERE id = b1) = 'bundle', 'bundle kind';

  -- Atomic checkout
  r := pg_temp.checkout(ARRAY[s1], 200000);
  ASSERT r->>'status' = 'price_changed', 'stale price ' || r::text;
  r := pg_temp.checkout(ARRAY[s1], 180000, NULL, 0, '12');
  ASSERT r->>'status' = 'invalid', 'bad phone ' || r::text;

  INSERT INTO public.discount_codes (code, normalized_code, discount_type, discount_value, max_uses_per_customer)
  VALUES (' uji10 ', 'x', 'PERCENTAGE', 10, 1) RETURNING id INTO dc;
  ASSERT (SELECT code = 'UJI10' AND normalized_code = 'UJI10' FROM public.discount_codes WHERE id = dc), 'code normalized';

  SELECT count(*) INTO n FROM public.orders;
  r := pg_temp.checkout(ARRAY[s1], 180000, dc, 5);
  ASSERT r->>'status' = 'discount_rejected', 'bad discount ' || r::text;
  ASSERT (SELECT count(*) FROM public.orders) = n, 'rejected checkout left an order';

  r := pg_temp.checkout(ARRAY[s1, b1], 780000, dc, 78000);
  ASSERT r->>'status' = 'ok', 'checkout ' || r::text;
  o := (r->>'order_id')::uuid;
  ASSERT (SELECT sum(final_unit_price) FROM public.order_items WHERE order_id = o) = 702000, 'allocation';
  ASSERT (SELECT discount_code FROM public.orders WHERE id = o) = 'UJI10', 'discount mirrored';
  ASSERT (SELECT promotion_name FROM public.order_items WHERE order_id = o AND sort_order = 0) = 'Promo Uji', 'promo snapshot';
  ASSERT (SELECT method_group FROM public.order_payments WHERE order_id = o) = 'QRIS', 'payment row';

  -- Transitions
  BEGIN
    UPDATE public.orders SET payment_status = 'REFUNDED' WHERE id = o;
    ASSERT false, 'illegal transition';
  EXCEPTION WHEN check_violation THEN NULL; END;

  UPDATE public.services SET name = 'Nama Baru' WHERE id = s1;
  ASSERT pg_temp.pay(o), 'pay';
  ASSERT (SELECT status FROM public.discount_code_redemptions WHERE order_id = o) = 'SUCCEEDED', 'redemption synced';
  SELECT v0.* INTO v FROM public.vouchers v0 JOIN public.order_items i ON i.id = v0.source_order_item_id WHERE i.order_id = o AND i.sort_order = 0;
  SELECT v0.* INTO v2 FROM public.vouchers v0 JOIN public.order_items i ON i.id = v0.source_order_item_id WHERE i.order_id = o AND i.sort_order = 1;
  ASSERT v.service_name = 'Uji Satu' AND v.amount = 180000, 'voucher snapshot';
  ASSERT v2.session_count = 3, 'bundle sessions';
  ASSERT (SELECT sum(list_amount) = 600000 AND sum(paid_amount) = 540000 FROM public.voucher_sessions WHERE voucher_id = v2.id), 'session split';
  ASSERT (SELECT voucher_id FROM public.orders WHERE id = o) = v.id, 'legacy link';
  ASSERT (SELECT count(*) FROM public.issue_order_vouchers(o)) = 2, 'idempotent issue';
  ASSERT (SELECT count(*) FROM public.claim_voucher_deliveries(NULL, NULL, v.id, ARRAY['EMAIL']::public.voucher_delivery_channel[])) = 1, 'claim';

  -- Reviews and redemption
  ASSERT public.submit_voucher_review(v.code, 5, 'ok', 'Sari')->>'status' = 'not_redeemed', 'early review';
  ASSERT public.redeem_voucher(v.code, boss)->>'status' = 'ok', 'redeem';
  ASSERT public.redeem_voucher(v.code, boss)->>'status' = 'already_redeemed', 'double redeem';
  ASSERT public.submit_voucher_review(v.code, 5, 'ok', 'Sari')->>'status' = 'ok', 'review';
  ASSERT public.submit_voucher_review(v.code, 5, 'ok', 'Sari')->>'status' = 'already_reviewed', 'second review';

  r := public.redeem_voucher(v2.code, cashier, 'panel', now(), 'nota-1');
  ASSERT r->>'status' = 'ok' AND (r->>'remaining_sessions')::int = 2, 'session 1 ' || r::text;
  ASSERT public.redeem_voucher(v2.code, cashier, 'panel', now(), 'nota-1')->>'status' = 'replayed', 'replay';
  PERFORM public.redeem_voucher(v2.code, cashier, 'panel', now(), 'nota-2');
  ASSERT public.restore_voucher(v2.code, cashier, now(), 'nota-9')->>'status' = 'mismatch', 'mismatch';
  ASSERT public.restore_voucher(v2.code, cashier, now(), 'nota-2')->>'status' = 'ok', 'restore';
  ASSERT public.restore_voucher(v2.code, cashier, now(), 'nota-2')->>'status' = 'replayed', 'restore replay';

  ASSERT public.extend_voucher(v2.id, 10, boss)->>'status' = 'ok', 'extend';
  ASSERT public.set_voucher_archived(v2.id, true, boss)->>'status' = 'still_active', 'archive active';

  -- Refund voids what is unused
  ASSERT pg_temp.pay(o, 'REFUNDED'), 'refund';
  ASSERT (SELECT status FROM public.voucher_overview WHERE id = v2.id) = 'VOIDED', 'refund void';
  ASSERT (SELECT status FROM public.voucher_overview WHERE id = v.id) = 'REDEEMED', 'redeemed kept';
  ASSERT public.redeem_voucher(v2.code, boss)->>'status' = 'voided', 'redeem voided';
  ASSERT (SELECT string_agg(event_type, ',' ORDER BY seq) FROM public.voucher_events WHERE voucher_id = v2.id)
    = 'issued,redeemed,redeemed,restored,extended,voided', 'history';
  ASSERT (SELECT actor_name FROM public.voucher_history WHERE voucher_id = v2.id AND receipt_key = 'nota-1') = 'Rina', 'actor name';

  -- Deletion and archive
  ASSERT NOT (SELECT success FROM public.hard_delete_orders(NULL)), 'delete all';
  ASSERT NOT (SELECT success FROM public.hard_delete_orders(ARRAY[o])), 'delete paid';
  ASSERT NOT (SELECT success FROM public.hard_delete_voucher(v.id)), 'delete voucher';
  ASSERT public.set_voucher_archived(v.id, true, boss)->>'status' = 'ok', 'archive voucher';
  ASSERT public.set_order_archived(o, true, boss)->>'status' = 'ok', 'archive order';

  -- Expiry and late payment
  o2 := (pg_temp.checkout(ARRAY[s2], 300000, dc, 30000, '6281200002222')->>'order_id')::uuid;
  ASSERT o2 IS NULL, 'same email limit';
  o2 := (pg_temp.checkout(ARRAY[s2], 300000)->>'order_id')::uuid;
  UPDATE public.orders SET created_at = now() - interval '49 hours' WHERE id = o2;
  ASSERT public.expire_stale_orders() >= 1, 'expire';
  ASSERT (SELECT payment_status = 'FAILED' AND expired_at IS NOT NULL FROM public.orders WHERE id = o2), 'expired';
  ASSERT pg_temp.pay(o2), 'late payment';
  ASSERT (SELECT expired_at IS NULL FROM public.orders WHERE id = o2), 'expiry cleared';

  -- Legacy direct writes
  SELECT v0.* INTO v FROM public.vouchers v0 JOIN public.order_items i ON i.id = v0.source_order_item_id WHERE i.order_id = o2;
  UPDATE public.vouchers SET is_redeemed = true, redeemed_at = now() WHERE id = v.id;
  ASSERT (SELECT redeemed_session_count FROM public.vouchers WHERE id = v.id) = 1, 'legacy redeem';
  UPDATE public.vouchers SET is_redeemed = false, redeemed_at = NULL WHERE id = v.id;
  UPDATE public.vouchers SET expiry_date = '2000-01-01' WHERE id = v.id;
  ASSERT (SELECT voided_at IS NOT NULL AND expiry_date = v.expiry_date FROM public.vouchers WHERE id = v.id), 'legacy void';

  -- Manual completion and unpaid deletion
  o2 := (pg_temp.checkout(ARRAY[s2], 300000)->>'order_id')::uuid;
  ASSERT public.admin_set_order_status(o2, 'COMPLETED', boss)->>'status' = 'ok', 'manual';
  ASSERT (SELECT count(*) FROM public.voucher_overview WHERE order_id = o2) = 1, 'manual issued';
  ASSERT EXISTS (SELECT 1 FROM public.order_status_events WHERE order_id = o2 AND source = 'admin' AND actor_id = boss), 'manual event';
  o2 := (pg_temp.checkout(ARRAY[s2], 300000)->>'order_id')::uuid;
  ASSERT (SELECT success FROM public.hard_delete_orders(ARRAY[o2])), 'delete unpaid';

  -- Promotion end
  UPDATE public.promotions SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' WHERE id = promo;
  ASSERT (SELECT price = 200000 AND active_promotion_id IS NULL FROM public.services WHERE id = s1), 'promo ended';

  -- Reporting
  ASSERT (SELECT order_count FROM public.list_admin_buyers('6281200001111')) = 3, 'buyers';
  ASSERT (SELECT count(*) FROM public.search_admin_orders('Uji Paket')) = 1, 'search';
  ASSERT (SELECT max(bucket_date) FROM public.get_admin_dashboard_aggregates()) = (now() AT TIME ZONE 'Asia/Jakarta')::date, 'jakarta day';

  UPDATE public.app_settings SET voucher_validity_days = 60;
  ASSERT (SELECT value FROM public.site_settings WHERE key = 'voucher_default_expiration_days') = '60', 'settings sync';
END $$;

RESET ROLE;
ROLLBACK;
\echo sales-lifecycle: all assertions passed
