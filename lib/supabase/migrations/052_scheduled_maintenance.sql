-- ============================================================================
-- Migration 052: Scheduled maintenance (pg_cron)
-- ============================================================================
--
-- Apply manually after 051. Skipped when pg_cron is not installed.
--   catalog-price-refresh  every minute: start and end promotion prices
--   expire-stale-orders    every 15 minutes: release abandoned orders
-- ============================================================================

DO $$
BEGIN
  IF to_regnamespace('cron') IS NULL THEN
    RAISE NOTICE 'pg_cron is not installed; maintenance jobs were not scheduled';
    RETURN;
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('catalog-price-refresh', 'expire-stale-orders');
  PERFORM cron.schedule('catalog-price-refresh', '* * * * *', 'SELECT public.refresh_service_prices()');
  PERFORM cron.schedule('expire-stale-orders', '*/15 * * * *', 'SELECT public.expire_stale_orders()');
END
$$;
