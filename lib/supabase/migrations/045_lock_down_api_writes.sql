-- ============================================================================
-- Migration 045: Close direct API writes to admins and sales tables
-- ============================================================================
--
-- Apply manually before deploying the app code. Not applied by CI.
-- This file is safe to apply on its own, ahead of 046-052.
--
-- 1. admins: a migration applied outside this repository on 2025-12-15
--    (fix_rls_performance_admins_table) added admins_insert, admins_update
--    and admins_delete. They let any signed-in user insert their own admins
--    row with any role. Only admins_select stays. Every write to admins goes
--    through the service role (lib/actions/admin-users.ts).
-- 2. Sales and catalog tables: the is_admin() policies gave every staff role
--    full write access through the API, past the role checks in
--    lib/auth/admin-rbac.ts. The app writes these tables with the service
--    role only. Read policies stay. site_settings and testimonials keep
--    their role-checked can_manage_crm() policies.
-- 3. hard_delete_voucher and reserve_discount_redemption are no longer
--    callable by anon or authenticated.
--
-- Also turn off public sign-up in Supabase Auth settings. A migration cannot
-- change that setting.
-- ============================================================================

BEGIN;

DROP POLICY IF EXISTS admins_insert ON public.admins;
DROP POLICY IF EXISTS admins_update ON public.admins;
DROP POLICY IF EXISTS admins_delete ON public.admins;

DO $$
DECLARE
  v_policy record;
  v_table text;
BEGIN
  -- Any other write policy on admins, whatever its name.
  FOR v_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'admins' AND cmd <> 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.admins', v_policy.policyname);
  END LOOP;

  FOREACH v_table IN ARRAY ARRAY[
    'admins', 'orders', 'order_items', 'vouchers', 'reviews', 'services',
    'service_categories', 'discount_codes', 'discount_code_redemptions',
    'scalev_webhook_events'
  ] LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM PUBLIC, anon, authenticated',
      v_table
    );
  END LOOP;

  FOR v_policy IN
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public'
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
      AND tablename IN (
        'orders', 'order_items', 'vouchers', 'reviews', 'services',
        'service_categories', 'discount_codes', 'discount_code_redemptions',
        'scalev_webhook_events'
      )
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', v_policy.policyname, v_policy.tablename);
  END LOOP;

  -- keep_alive exists only on the live project.
  IF to_regclass('public.keep_alive') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS keep_alive_insert_policy ON public.keep_alive';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.keep_alive FROM anon, authenticated';
  END IF;
END
$$;

DROP POLICY IF EXISTS "Allow admin full access to order items" ON public.order_items;
CREATE POLICY order_items_select ON public.order_items
  FOR SELECT TO authenticated USING ((SELECT public.is_admin()));

REVOKE EXECUTE ON FUNCTION public.hard_delete_voucher(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hard_delete_voucher(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.reserve_discount_redemption(uuid, uuid, text, text, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_discount_redemption(uuid, uuid, text, text, integer, integer, integer)
  TO service_role;

COMMIT;
