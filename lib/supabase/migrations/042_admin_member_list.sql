-- ============================================================================
-- Migration 042: Admin member list filtered and paged in the database
-- ============================================================================
--
-- Apply manually before deploying the app code that calls these functions.
--
-- Problem: the admin member list (and its "Siap follow up" box and CSV export)
-- loaded every member, every live stamp and the recent reward claims into the
-- server, then computed tier / stamp count / next reward, filtered, sorted and
-- paged in JavaScript on every search keystroke and page change.
--
-- This migration moves that work into Postgres, with the same rules the app
-- used in JavaScript (checked row-for-row against it on random data before
-- the JavaScript copy was removed):
--   * current period and stamp count come from member_preview_cycle, the same
--     roll-over the member summary and list_recent_members already use;
--   * tier = max(tier from stamps, carried base tier);
--   * next reward = the lowest configured milestone (named reward) above the
--     stamp count that is not already claimed in the current period, or the
--     default 5..30 milestones when no reward has a name;
--   * last visit = newest non-voided stamp;
--   * order: last visit (newest first, members without visits last), then
--     join date (newest first), then name.
-- Phone normalization stays in the app: it passes the exact normalized phone
-- and the digit fragments to match, so the search rules live in one place.
--
-- Functions:
--   admin_member_list_rows()               every member with computed fields
--   list_admin_members(...)                filtered, sorted, paged + total
--   list_admin_member_follow_up(near, freq) the "Siap follow up" groups
--
-- All three are SECURITY INVOKER and executable by service_role only, like
-- the other membership functions.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_member_list_rows()
RETURNS TABLE (
  id uuid,
  name text,
  phone text,
  effective_tier smallint,
  stamp_count integer,
  last_visit_at timestamptz,
  created_at timestamptz,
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
    SELECT defaults.milestone::smallint, NULL::text
    FROM unnest(ARRAY[5, 10, 15, 20, 25, 30]) AS defaults (milestone)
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

-- p_query: trimmed search text ('' or NULL = no search). Matches when the
--   name contains it (case-insensitive), the phone equals p_phone_exact, or
--   the phone contains any of p_phone_fragments (each at least 3 digits).
-- p_tier: 0..3, or NULL for every tier.
-- p_page is clamped to the last page. p_page_size NULL returns every row
--   (CSV export).
CREATE OR REPLACE FUNCTION public.list_admin_members(
  p_query text,
  p_phone_exact text,
  p_phone_fragments text[],
  p_tier smallint,
  p_page integer,
  p_page_size integer
)
RETURNS TABLE (
  id uuid,
  name text,
  phone text,
  effective_tier smallint,
  stamp_count integer,
  last_visit_at timestamptz,
  created_at timestamptz,
  next_milestone smallint,
  next_reward_name text,
  wa_consent boolean,
  total_count bigint,
  page integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH filtered AS MATERIALIZED (
    SELECT member_list.*
    FROM public.admin_member_list_rows() AS member_list
    WHERE (p_tier IS NULL OR member_list.effective_tier = p_tier)
      AND (
        COALESCE(p_query, '') = ''
        OR strpos(lower(member_list.name), lower(p_query)) > 0
        OR (p_phone_exact IS NOT NULL AND member_list.phone = p_phone_exact)
        OR EXISTS (
          SELECT 1
          FROM unnest(COALESCE(p_phone_fragments, ARRAY[]::text[])) AS fragment
          WHERE char_length(fragment) >= 3
            AND strpos(member_list.phone, fragment) > 0
        )
      )
  ),
  bounds AS (
    SELECT
      count(*) AS total_count,
      CASE
        WHEN p_page_size IS NULL THEN 1
        ELSE LEAST(
          GREATEST(COALESCE(p_page, 1), 1),
          GREATEST(ceil(count(*)::numeric / GREATEST(p_page_size, 1))::integer, 1)
        )
      END AS page
    FROM filtered
  ),
  ranked AS (
    SELECT
      filtered.*,
      row_number() OVER (
        ORDER BY
          filtered.last_visit_at DESC NULLS LAST,
          filtered.created_at DESC,
          filtered.name,
          filtered.id
      ) AS position
    FROM filtered
  )
  SELECT
    ranked.id,
    ranked.name,
    ranked.phone,
    ranked.effective_tier,
    ranked.stamp_count,
    ranked.last_visit_at,
    ranked.created_at,
    ranked.next_milestone,
    ranked.next_reward_name,
    ranked.wa_consent,
    bounds.total_count,
    bounds.page
  FROM ranked
  CROSS JOIN bounds
  WHERE p_page_size IS NULL
    OR (
      ranked.position > (bounds.page - 1)::bigint * GREATEST(p_page_size, 1)
      AND ranked.position <= bounds.page::bigint * GREATEST(p_page_size, 1)
    )
  ORDER BY ranked.position;
$$;

-- "Siap follow up": members one stamp short of their next reward, then the
-- most frequent visitors among the rest (same order rules as the list).
CREATE OR REPLACE FUNCTION public.list_admin_member_follow_up(
  p_near_limit integer,
  p_frequent_limit integer
)
RETURNS TABLE (
  follow_up_group text,
  id uuid,
  name text,
  phone text,
  effective_tier smallint,
  stamp_count integer,
  last_visit_at timestamptz,
  created_at timestamptz,
  next_milestone smallint,
  next_reward_name text,
  wa_consent boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH member_list AS MATERIALIZED (
    SELECT * FROM public.admin_member_list_rows()
  ),
  near AS (
    SELECT member_list.*
    FROM member_list
    WHERE member_list.next_milestone = member_list.stamp_count + 1
    ORDER BY
      member_list.last_visit_at DESC NULLS LAST,
      member_list.created_at DESC,
      member_list.name,
      member_list.id
    LIMIT GREATEST(COALESCE(p_near_limit, 8), 0)
  ),
  frequent AS (
    SELECT member_list.*
    FROM member_list
    WHERE member_list.stamp_count > 0
      AND NOT EXISTS (SELECT 1 FROM near WHERE near.id = member_list.id)
    ORDER BY
      member_list.stamp_count DESC,
      member_list.last_visit_at DESC NULLS LAST,
      member_list.created_at DESC,
      member_list.name,
      member_list.id
    LIMIT GREATEST(COALESCE(p_frequent_limit, 5), 0)
  )
  SELECT 'near'::text, near.* FROM near
  UNION ALL
  SELECT 'frequent'::text, frequent.* FROM frequent;
$$;

REVOKE ALL ON FUNCTION public.admin_member_list_rows() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_member_list_rows() TO service_role;

REVOKE ALL ON FUNCTION public.list_admin_members(text, text, text[], smallint, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_admin_members(text, text, text[], smallint, integer, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.list_admin_member_follow_up(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_admin_member_follow_up(integer, integer)
  TO service_role;
