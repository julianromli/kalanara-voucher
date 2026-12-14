import { z } from "zod";
import { memberListSearchTerms } from "@/lib/membership/list";
import { toMemberListRow } from "@/lib/membership/admin-data";
import { getAdminClient } from "@/lib/supabase/admin";
import { parseBody } from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const PANEL_LIST_MAX_PAGE_SIZE = 50;
const PANEL_LIST_MAX_PAGE = 10_000;

const bodySchema = z.object({
  q: z.string().max(100).optional().default(""),
  page: z.number().int().min(1).max(PANEL_LIST_MAX_PAGE).optional().default(1),
  pageSize: z.number().int().min(1).max(PANEL_LIST_MAX_PAGE_SIZE).optional().default(PANEL_LIST_MAX_PAGE_SIZE),
  tier: z.enum(["all", "0", "1", "2", "3"]).optional().default("all"),
});

// "Semua member": search by name or phone, filter by level, 50 per page.
export const POST = panelRoute({ action: "panel.member_list", write: false }, async ({ body }) => {
  const input = parseBody(bodySchema, body);
  if (!input) return panelFail("invalid_request");

  const terms = memberListSearchTerms(input.q.trim());
  const { data, error } = await getAdminClient().rpc("list_admin_members", {
    p_query: terms.query,
    p_phone_exact: terms.phoneExact,
    p_phone_fragments: terms.phoneFragments,
    p_tier: input.tier === "all" ? null : Number(input.tier),
    p_page: input.page,
    p_page_size: input.pageSize,
  });
  if (error) throwDbError(error);

  const rows = data ?? [];
  const total = Number(rows[0]?.total_count ?? 0);
  // The database clamps the page to the last one; an empty result has only page 1.
  const totalPages = Math.min(PANEL_LIST_MAX_PAGE, Math.max(1, Math.ceil(total / input.pageSize)));
  return panelOk(
    {
      members: rows.map(toMemberListRow),
      page: Math.min(rows[0]?.page ?? 1, totalPages),
      pageSize: input.pageSize,
      total,
      totalPages,
    },
    // Never the search text: it can be a phone or a name.
    { details: { page: input.page, tier: input.tier, searched: input.q.trim() !== "" } }
  );
});
