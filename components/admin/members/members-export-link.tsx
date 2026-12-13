import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export const MEMBERS_EXPORT_PATH = "/api/admin/members/export";

interface MembersExportLinkProps {
  /** Query for the export route; empty values are left out. */
  params: Record<string, string>;
  disabled?: boolean;
  label?: string;
}

// Selector params whose "all" is the default and can be left out. Search
// text is never dropped, even when someone searches for the word "all".
const DEFAULT_ALL_KEYS = new Set(["tier", "status"]);

export function membersExportHref(params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (!value) continue;
    if (DEFAULT_ALL_KEYS.has(key) && value === "all") continue;
    search.set(key, value);
  }
  return `${MEMBERS_EXPORT_PATH}?${search.toString()}`;
}

export function MembersExportLink({
  params,
  disabled = false,
  label = "Export CSV",
}: MembersExportLinkProps) {
  if (disabled) {
    return (
      <Button type="button" variant="outline" size="sm" disabled>
        <Download className="size-4" aria-hidden="true" />
        {label}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={membersExportHref(params)} download>
        <Download className="size-4" aria-hidden="true" />
        {label}
      </a>
    </Button>
  );
}
