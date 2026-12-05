-- ============================================================================
-- Migration 041: Revoke public EXECUTE on SECURITY DEFINER helper functions
-- ============================================================================
--
-- Apply manually, only after Faiz approves. Not applied by CI.
--
-- Problem: Postgres grants EXECUTE to PUBLIC by default, and Supabase also
-- grants it to anon and authenticated. These SECURITY DEFINER helpers were
-- therefore callable through PostgREST /rpc with only the public anon key:
--   * generate_voucher_code(): mints codes from md5(random()). The app does
--     not call it (codes come from lib/payment/voucher-code.ts), so no client
--     role needs it.
--   * heartbeat(): keep-alive helper run by pg_cron as the database owner.
--     The GitHub keep-alive workflow only uses REST tables and the edge
--     function, never /rpc/heartbeat. Created outside the repo migrations,
--     so it is handled only if present.
--   * can_manage_crm(): CRM permission check used by RLS policies that are
--     scoped TO authenticated. Policies run with the caller's privileges, so
--     authenticated must keep EXECUTE. anon never evaluates those policies.
--
-- Legitimate callers keep working: pg_cron and service_role are unaffected,
-- and the CRM policies keep EXECUTE for authenticated.
--
-- Rollback (if a real caller turns out to need it):
--   grant execute on function public.<fn>() to anon, authenticated;

begin;

revoke execute on function public.generate_voucher_code() from public, anon, authenticated;
grant execute on function public.generate_voucher_code() to service_role;

do $$
begin
  if to_regprocedure('public.heartbeat()') is not null then
    execute 'revoke execute on function public.heartbeat() from public, anon, authenticated';
    execute 'grant execute on function public.heartbeat() to service_role';
  end if;
end
$$;

revoke execute on function public.can_manage_crm() from public, anon;
grant execute on function public.can_manage_crm() to authenticated, service_role;

-- The body only references public.admins and auth.uid(), both schema
-- qualified, so an empty search_path is safe and blocks search_path hijacks.
alter function public.can_manage_crm() set search_path = '';

commit;
