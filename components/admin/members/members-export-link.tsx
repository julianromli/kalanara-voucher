import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";

export const MEMBERS_EXPORT_PATH = "/api/admin/members/export";

interface MembersExportLinkProps {
  /** Query for the export route; empty values are left out. */
  params: Record<string, string>;
  disabled?: boolean;
  label?: string;
}

export function membersExportHref(params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && !(key !== "type" && value === "all")) search.set(key, value);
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
        <HugeiconsIcon icon={Download04Icon} size={16} />
        {label}
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={membersExportHref(params)} download>
        <HugeiconsIcon icon={Download04Icon} size={16} />
        {label}
      </a>
    </Button>
  );
}
