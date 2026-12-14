import { getAdminClient } from "@/lib/supabase/admin";
import { panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

// Active voucher services, for the panel's treatment -> service pairing.
export const GET = panelRoute({ action: "panel.services_list", write: false }, async () => {
  const { data, error } = await getAdminClient()
    .from("services")
    .select("id, name, duration")
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (error) throwDbError(error);
  return panelOk({ services: data ?? [] });
});
