"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus } from "lucide-react";
import { MemberDetail } from "@/components/admin/members/member-detail";
import {
  MemberDirectory,
  type MemberListView,
} from "@/components/admin/members/member-directory";
import { MemberScanPanel } from "@/components/admin/members/member-scan-panel";
import { RegisterMemberDialog } from "@/components/admin/members/register-member-dialog";
import { useMemberLookup } from "@/components/admin/members/use-member-lookup";
import { AdminPageBody } from "@/components/admin/admin-page";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { listRecentMembers, type ListMembersResult } from "@/lib/actions/members";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  firstName,
  formatMemberTime,
  formatMemberWeekday,
  memberInitials,
} from "@/lib/membership/format";
import { createLatestRequestGate } from "@/lib/membership/latest-request";
import type { StampLogRow } from "@/lib/membership/stamp-log";
import type { MemberSummary } from "@/lib/membership/summary";

interface RecentMember {
  id: string;
  name: string;
  source: string;
  created_at: string;
  stamp_count: number;
  last_stamp_at: string | null;
  last_stamp_service: string | null;
  last_claim_at: string | null;
  last_claim_name: string | null;
}

interface MembersClientProps {
  initialRecent: RecentMember[];
  /** The member from `?member=`, resolved on the server. */
  initialSummary?: MemberSummary | null;
  /** `?member=` was set but did not open a member. */
  memberLinkFailed?: boolean;
  /** Where "Kembali ke daftar" goes when the card came from `?member=`. */
  listHref?: string;
  view?: MemberListView;
  members?: ListMembersResult | null;
  stamps?: AdminPage<StampLogRow> | null;
  services: Array<{ id: string; name: string; duration: number }>;
  servicesError?: boolean;
}

export function MembersClient({
  initialRecent,
  initialSummary = null,
  memberLinkFailed = false,
  listHref,
  view = "members",
  members = null,
  stamps = null,
  services,
  servicesError = false,
}: MembersClientProps) {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const { showToast } = useToast();
  const [recent, setRecent] = useState(initialRecent);
  const [summary, setSummary] = useState<MemberSummary | null>(initialSummary);
  // Bumped on every open so the detail starts fresh, even for the same member.
  const [openCount, setOpenCount] = useState(0);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [pickedServiceId, setPickedServiceId] = useState("");
  // Every action that changes the open member takes a ticket. Only the newest
  // ticket may write the member it got back, so a slow answer from an older
  // action (for example the add before an undo) can't overwrite a newer one.
  const [summaryGate] = useState(createLatestRequestGate);
  const [recentGate] = useState(createLatestRequestGate);
  const canManage = hasPermission(AdminPermission.MEMBERS_SETTINGS);
  const today = useMemo(() => formatMemberWeekday(), []);
  // Fall back to the first treatment if the picked one is gone after a reload.
  const serviceId = services.some((service) => service.id === pickedServiceId)
    ? pickedServiceId
    : services[0]?.id ?? "";

  function openMember(next: MemberSummary) {
    summaryGate.begin();
    setSummary(next);
    setOpenCount((count) => count + 1);
  }

  const lookup = useMemberLookup({
    summaryGate,
    initialStatus: initialSummary ? "found" : "idle",
    onOpen: openMember,
    onClear: () => {
      summaryGate.begin();
      setSummary(null);
    },
    onError: (message) => showToast(message, "error"),
  });

  function refreshRecent() {
    const ticket = recentGate.begin();
    void listRecentMembers()
      .then((listed) => {
        if (recentGate.isLatest(ticket) && listed.status === "ok") setRecent(listed.members);
      })
      .catch(() => {
        // The list stays as it was; the next stamp tries again.
      });
  }

  function backToList() {
    summaryGate.begin();
    setSummary(null);
    lookup.reset();
    // The lists render on the server: drop ?member= if the card came from a
    // link, otherwise re-render so counts reflect this visit.
    if (initialSummary || memberLinkFailed) router.replace(listHref ?? "/admin/members", { scroll: false });
    else router.refresh();
  }

  return (
    <>
      <DashboardHeader
        title={`Member · ${today}`}
        showActions={false}
        endSlot={
          canManage ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="icon" variant="ghost" aria-label="Pengaturan member">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => router.push("/admin/members/settings")}>
                  Pengaturan member
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />
      <AdminPageBody>
        <div className="flex justify-end">
          <Button type="button" onClick={() => setRegisterOpen(true)}>
            <Plus className="size-4" />
            Daftar member baru
          </Button>
        </div>
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="min-w-0">
            <MemberScanPanel
              onScan={(value) => void lookup.lookup(value)}
              status={lookup.scanStatus}
              statusName={summary ? firstName(summary.name) : undefined}
              manualValue={lookup.manual}
              onManualChange={lookup.changeManual}
              onManualSubmit={() => void lookup.lookup(lookup.manual)}
              nameResults={lookup.nameResults}
              nameStatus={lookup.nameStatus}
              onPickNameResult={(memberId) => void lookup.selectMember(memberId)}
            />
            {lookup.scanStatus === "not_found" ? (
              <Button type="button" className="mt-3" onClick={() => setRegisterOpen(true)}>
                Daftarkan {lookup.manual || "nomor ini"}
              </Button>
            ) : null}
            <section className="mt-6">
              <h2 className="px-2 text-sm font-medium">Barusan dilayani</h2>
              <ul className="-mx-2 mt-1">
                {recent.length === 0 ? (
                  <li className="px-2 py-3 text-sm text-muted-foreground">Belum ada member.</li>
                ) : (
                  recent.map((member) => {
                    const activity = recentActivity(member);
                    const current = summary?.id === member.id;
                    return (
                      <li key={member.id}>
                        <button
                          type="button"
                          aria-current={current ? "true" : undefined}
                          onClick={() => void lookup.selectMember(member.id)}
                          className={`flex h-13 w-full items-center gap-3 rounded-lg px-2 text-left transition-colors outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 ${current ? "bg-muted/40" : ""}`}
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                            {memberInitials(member.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{member.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {activity.subtitle}
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatMemberTime(activity.at)}
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </section>
          </div>

          <div className="min-w-0">
            {summary ? (
              <MemberDetail
                key={`${summary.id}:${openCount}`}
                summary={summary}
                summaryGate={summaryGate}
                onSummary={(fresh) =>
                  setSummary((current) => (current?.id === fresh.id ? fresh : current))
                }
                onReopen={(memberId) => void lookup.selectMember(memberId)}
                onActivity={refreshRecent}
                onBack={backToList}
                services={services}
                servicesError={servicesError}
                serviceId={serviceId}
                onServiceChange={setPickedServiceId}
                canManage={canManage}
              />
            ) : (
              <>
                {memberLinkFailed ? (
                  <p
                    className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm"
                    role="alert"
                  >
                    Kartu member dari link gagal dibuka. Cari lewat nama atau nomor HP.
                  </p>
                ) : null}
                <MemberDirectory
                  view={view}
                  members={members}
                  stamps={stamps}
                  onSelect={(memberId) => void lookup.selectMember(memberId)}
                />
              </>
            )}
          </div>
        </div>
      </AdminPageBody>

      <RegisterMemberDialog
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        initialPhone={lookup.scanStatus === "not_found" ? lookup.manual : ""}
        onCreated={(created) => {
          lookup.markFound();
          openMember(created);
          refreshRecent();
        }}
        onOpenExisting={(memberId) => {
          setRegisterOpen(false);
          void lookup.selectMember(memberId);
        }}
      />
    </>
  );
}

function recentActivity(member: RecentMember): { at: string; subtitle: string } {
  const claimIsNewer = Boolean(
    member.last_claim_at &&
      (!member.last_stamp_at || member.last_claim_at > member.last_stamp_at),
  );
  if (claimIsNewer && member.last_claim_at && member.last_claim_name) {
    return {
      at: member.last_claim_at,
      subtitle: `Klaim ${member.last_claim_name}`,
    };
  }
  if (member.last_stamp_at) {
    return {
      at: member.last_stamp_at,
      subtitle: member.stamp_count > 0 ? `Stamp ke-${member.stamp_count}` : "Stamp tercatat",
    };
  }
  if (member.source === "self_signup") {
    return { at: member.created_at, subtitle: "Member baru · daftar sendiri" };
  }
  return { at: member.created_at, subtitle: "Member baru" };
}
