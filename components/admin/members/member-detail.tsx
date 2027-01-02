"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import {
  AddStampBar,
  cappedReason,
  isNetworkFailure,
  stampFailureMessage,
  stampThrownMessage,
} from "@/components/admin/members/add-stamp-bar";
import { ClaimRewardDialog } from "@/components/admin/members/claim-reward-dialog";
import { EditMemberDialog } from "@/components/admin/members/edit-member-dialog";
import { MemberCard } from "@/components/admin/members/member-card";
import { MemberPurchaseHistory } from "@/components/admin/members/member-purchase-history";
import { RewardList } from "@/components/admin/members/reward-list";
import { StampTrack } from "@/components/admin/members/stamp-track";
import { VisitHistory } from "@/components/admin/members/visit-history";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/context/ToastContext";
import {
  addStamp,
  getMember,
  getMemberWaLink,
  listMemberProfileAudit,
  redeemBirthday,
  rotateCardToken,
  voidClaim,
  voidStamp,
  type MemberProfileAuditRow,
} from "@/lib/actions/members";
import { progressCopy, resetBanner, stampBanner } from "@/lib/membership/copy";
import { firstName, formatMemberDate, jakartaDateISO } from "@/lib/membership/format";
import { createLatestRequestGate, type LatestRequestGate } from "@/lib/membership/latest-request";
import { STAMP_CAP } from "@/lib/membership/rules";
import type { MemberSummary } from "@/lib/membership/summary";
import { memberCardUrl } from "@/lib/membership/urls";

const JUST_ADDED_MS = 6000;

interface MemberDetailProps {
  summary: MemberSummary;
  /**
   * Shared with the lookup: every action that changes the open member takes a
   * ticket, and only the newest ticket may write the member it got back.
   */
  summaryGate: LatestRequestGate;
  /** Show a fresh summary for this member (ignored if another member is open). */
  onSummary: (summary: MemberSummary) => void;
  /** Open a member again from the server, e.g. after an edit that returned no summary. */
  onReopen: (memberId: string) => void;
  /** Reload "Barusan dilayani" after a stamp, claim or correction. */
  onActivity: () => void;
  onBack: () => void;
  services: Array<{ id: string; name: string; duration: number }>;
  servicesError: boolean;
  serviceId: string;
  onServiceChange: (serviceId: string) => void;
  canManage: boolean;
}

/**
 * The open member card and everything the cashier does on it. Mount it with a
 * key per opened member: banners, dialogs and the audit list start fresh.
 */
export function MemberDetail({
  summary,
  summaryGate,
  onSummary,
  onReopen,
  onActivity,
  onBack,
  services,
  servicesError,
  serviceId,
  onServiceChange,
  canManage,
}: MemberDetailProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const memberId = summary.id;
  const [banner, setBanner] = useState<string | null>(() => resetBanner(summary));
  const [confirm, setConfirm] = useState<{ serviceName: string; createdAt: string } | null>(null);
  const [stampError, setStampError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const justAddedTimer = useRef<number | null>(null);
  const [claimMilestone, setClaimMilestone] = useState<number | null>(null);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotatePending, setRotatePending] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [auditRows, setAuditRows] = useState<MemberProfileAuditRow[]>([]);
  const [auditStatus, setAuditStatus] = useState<"idle" | "loading" | "ok" | "error">(
    canManage ? "loading" : "idle",
  );
  const [auditGate] = useState(createLatestRequestGate);
  // Bumped after each write so the stamp history reloads exactly once per write.
  const [historyVersion, setHistoryVersion] = useState(0);
  const progress = progressCopy(summary);
  const resetNote = resetBanner(summary);
  const claimRewardRow = summary.rewards.find((reward) => reward.milestone === claimMilestone);

  function applySummary(fresh: MemberSummary, ticket: number) {
    if (summaryGate.isLatest(ticket)) onSummary(fresh);
  }

  async function reloadSummary(ticket: number) {
    const fresh = await getMember(memberId);
    if (fresh.status === "ok") applySummary(fresh.summary, ticket);
  }

  /** Use the summary an action sent back; fetch one only when it sent none. */
  function afterWrite(fresh: MemberSummary | null | undefined, ticket: number) {
    setHistoryVersion((version) => version + 1);
    if (fresh) applySummary(fresh, ticket);
    else void reloadSummary(ticket);
    onActivity();
  }

  function loadAudit() {
    if (!canManage) return;
    const ticket = auditGate.begin();
    setAuditStatus("loading");
    void listMemberProfileAudit(memberId)
      .then((result) => {
        if (!auditGate.isLatest(ticket)) return;
        setAuditRows(result.status === "ok" ? result.rows : []);
        setAuditStatus(result.status === "ok" ? "ok" : "error");
      })
      .catch(() => {
        if (!auditGate.isLatest(ticket)) return;
        setAuditRows([]);
        setAuditStatus("error");
      });
  }

  const loadAuditOnOpen = useEffectEvent(loadAudit);
  useEffect(() => {
    loadAuditOnOpen();
  }, [memberId]);

  useEffect(
    () => () => {
      if (justAddedTimer.current != null) window.clearTimeout(justAddedTimer.current);
    },
    [],
  );

  function undoStamp(stampId: string) {
    const ticket = summaryGate.begin();
    setJustAdded(false);
    setBanner(null);
    void voidStamp({ stampId })
      .then((voided) => {
        if (voided.status !== "ok") {
          showToast(
            voided.status === "reward_claimed"
              ? "Stamp nggak bisa dibatalin. Reward-nya udah diklaim."
              : "Stamp nggak bisa dibatalin. Lewat 5 menit.",
            "error",
          );
          return;
        }
        afterWrite("summary" in voided ? voided.summary : null, ticket);
      })
      .catch((error: unknown) => {
        showToast(
          isNetworkFailure(error)
            ? "Stamp nggak bisa dibatalin. Koneksi putus."
            : "Stamp nggak bisa dibatalin. Server lagi bermasalah.",
          "error",
        );
        // The undo may or may not have landed; show what the server has.
        void reloadSummary(ticket);
      });
  }

  async function submitStamp(confirmSameDay = false) {
    if (!serviceId) return;
    const ticket = summaryGate.begin();
    setPending(true);
    setStampError(null);
    let result: Awaited<ReturnType<typeof addStamp>>;
    try {
      result = await addStamp({ memberId, serviceId, confirmSameDay });
    } catch (error) {
      setPending(false);
      setStampError(stampThrownMessage(error));
      return;
    }
    setPending(false);
    if (result.status === "needs_confirm") {
      setConfirm({
        serviceName: ("serviceName" in result && result.serviceName) || "treatment",
        createdAt: ("createdAt" in result && result.createdAt) || new Date().toISOString(),
      });
      return;
    }
    const fresh = "summary" in result ? result.summary : null;
    if (result.status === "capped") {
      setBanner("Stamp periode ini udah penuh. Mulai lagi dari 0 setelah reset.");
      if (fresh) applySummary(fresh, ticket);
      else void reloadSummary(ticket);
      return;
    }
    if (result.status !== "ok" || !("stampId" in result) || !result.stampId) {
      setStampError(stampFailureMessage(result.status));
      return;
    }
    const stampId = result.stampId;
    setConfirm(null);
    setJustAdded(true);
    // Restart the window on every stamp, so an older timer can't clear it early.
    if (justAddedTimer.current != null) window.clearTimeout(justAddedTimer.current);
    justAddedTimer.current = window.setTimeout(() => {
      justAddedTimer.current = null;
      setJustAdded(false);
    }, JUST_ADDED_MS);
    // The banner shows only what this stamp changed; a plain stamp clears it.
    setBanner(stampBanner(result, summary.name, summary.tiers));
    showToast(`Stamp ke-${result.count} tercatat`, "success", {
      duration: JUST_ADDED_MS,
      actionLabel: "Batalkan",
      onAction: () => undoStamp(stampId),
    });
    afterWrite(fresh, ticket);
  }

  function redeemBirthdayDiscount() {
    if (!services.some((service) => service.id === serviceId)) return;
    const ticket = summaryGate.begin();
    void redeemBirthday({ memberId, serviceId })
      .then((result) => {
        if (result.status !== "ok") {
          showToast(
            result.status === "invalid_service"
              ? "Treatment ini udah nggak aktif. Muat ulang halaman, lalu pilih yang lain."
              : "Diskon ultah belum tercatat.",
            "error",
          );
          return;
        }
        showToast("Diskon ultah dipakai", "success");
        const fresh = "summary" in result ? result.summary : null;
        if (fresh) applySummary(fresh, ticket);
        else void reloadSummary(ticket);
      })
      .catch(() => {
        showToast("Diskon ultah belum tercatat. Koneksi putus.", "error");
      });
  }

  function sendCardLink() {
    // Open the tab inside the click so the popup blocker allows it.
    // "noopener" would make window.open return null, so cut the opener by
    // hand once the tab exists.
    const popup = window.open("", "_blank");
    if (popup) popup.opener = null;
    void getMemberWaLink({ memberId, kind: "card" })
      .then((result) => {
        if (result.status === "ok" && popup) {
          popup.location.href = result.url;
          return;
        }
        popup?.close();
        showToast("Link WhatsApp gagal dibuka", "error");
      })
      .catch(() => {
        popup?.close();
        showToast("Link WhatsApp gagal dibuka", "error");
      });
  }

  function copyCardLink() {
    void navigator.clipboard
      .writeText(memberCardUrl(summary.cardToken))
      .then(() => showToast("Link tersalin", "success", { duration: 1500 }))
      .catch(() => showToast("Link gagal disalin", "error"));
  }

  function rotateLink() {
    const ticket = summaryGate.begin();
    setRotatePending(true);
    void rotateCardToken({ memberId })
      .then(async (result) => {
        setRotatePending(false);
        setRotateOpen(false);
        if (result.status === "ok") {
          applySummary(result.summary, ticket);
          showToast("Link kartu diganti", "success");
          return;
        }
        if (result.status === "rotated") {
          await reloadSummary(ticket);
          showToast("Link kartu diganti. Muat ulang kartu kalau salin link masih yang lama.", "success");
          return;
        }
        showToast("Link belum diganti. Koneksi putus.", "error");
      })
      .catch(() => {
        setRotatePending(false);
        showToast("Link belum diganti. Koneksi putus.", "error");
      });
  }

  function claimed(claimId: string, rewardName: string, fresh: MemberSummary | null) {
    const ticket = summaryGate.begin();
    setBanner(null);
    showToast(`${rewardName} diklaim`, "success", {
      duration: JUST_ADDED_MS,
      actionLabel: "Batalkan",
      onAction: () => {
        const undoTicket = summaryGate.begin();
        void voidClaim({ claimId })
          .then((result) => {
            if (result.status !== "ok") {
              showToast("Klaim nggak bisa dibatalin.", "error");
              return;
            }
            afterWrite("summary" in result ? result.summary : null, undoTicket);
          })
          .catch(() => {
            showToast("Klaim nggak bisa dibatalin. Koneksi putus.", "error");
          });
      },
    });
    afterWrite(fresh, ticket);
  }

  return (
    <div className="space-y-5">
      <div>
        <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2" onClick={onBack}>
          <ChevronLeft className="size-4" />
          Kembali ke daftar
        </Button>
        <MemberCard
          summary={summary}
          canManageSettings={canManage}
          onEdit={() => setEditOpen(true)}
          auditRows={auditRows}
          auditStatus={auditStatus}
          onSendLink={sendCardLink}
          onCopyLink={copyCardLink}
          onRotateLink={() => setRotateOpen(true)}
        />
      </div>
      {summary.birthday.eligible ? (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-3 text-sm">
          <p>
            {firstName(summary.name)} lagi di minggu ulang tahun. Diskon 25% buat 1 treatment, berlaku{" "}
            {formatMemberDate(summary.birthday.windowStart)}–{formatMemberDate(summary.birthday.windowEnd)}. Sekali
            setahun.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={redeemBirthdayDiscount}>
            Pakai diskon
          </Button>
        </div>
      ) : null}
      {servicesError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
          <p className="font-medium">Daftar treatment gagal dimuat.</p>
          <p className="mt-1 text-muted-foreground">Stamp dan klaim belum bisa dilanjut sampai daftarnya ke-load.</p>
          <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => router.refresh()}>
            Coba lagi
          </Button>
        </div>
      ) : services.length === 0 ? (
        <p className="rounded-xl border px-4 py-3 text-sm text-muted-foreground">
          Belum ada treatment aktif. Stamp dan klaim belum bisa dilanjut.
        </p>
      ) : null}
      {banner ? (
        <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm" role="status">
          <p className="font-medium">{banner}</p>
        </div>
      ) : null}
      {resetNote && !banner ? <div className="rounded-xl bg-muted px-4 py-3 text-sm">{resetNote}</div> : null}
      <div>
        <p className="text-4xl font-semibold tracking-tight tabular-nums">
          {summary.stampCount} <span className="text-base font-medium text-muted-foreground">stamp</span>
        </p>
        <p className="mt-1 text-sm font-medium">{progress.title}</p>
        {progress.detail ? <p className="text-sm text-muted-foreground">{progress.detail}</p> : null}
        <StampTrack
          tiers={summary.tiers}
          count={summary.stampCount} names={summary.rewards.map((reward) => reward.name)} />
      </div>
      <AddStampBar
        services={services}
        serviceId={serviceId}
        onServiceChange={onServiceChange}
        disabledReason={summary.stampCount >= STAMP_CAP ? cappedReason(summary.resetOn) : null}
        justAdded={justAdded}
        confirm={confirm ? { ...confirm, memberName: summary.name } : null}
        error={stampError}
        pending={pending}
        hasStampToday={summary.stamps.some((stamp) => stamp.visitDate === jakartaDateISO()) || justAdded}
        onAdd={() => void submitStamp(false)}
        onConfirm={() => void submitStamp(true)}
        onCancelConfirm={() => setConfirm(null)}
        onRetry={() => void submitStamp(Boolean(confirm))}
      />
      <div className="grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
        <RewardList summary={summary} onClaim={setClaimMilestone} />
        <VisitHistory
          summary={summary}
          version={historyVersion}
          services={services}
          onCorrected={(message) => {
            const ticket = summaryGate.begin();
            setBanner(null);
            setJustAdded(false);
            showToast(message, "success");
            // Corrections send no summary back, so this reloads it once.
            afterWrite(null, ticket);
          }}
        />
      </div>
      <MemberPurchaseHistory phone={summary.phone} />

      <EditMemberDialog
        open={editOpen}
        summary={summary}
        onOpenChange={setEditOpen}
        onSaved={(next, savedId) => {
          showToast("Data member tersimpan.", "success");
          if (savedId !== memberId) return;
          if (next) {
            summaryGate.begin();
            onSummary(next);
            loadAudit();
            onActivity();
          } else {
            onReopen(savedId);
          }
        }}
      />
      {claimRewardRow?.name ? (
        <ClaimRewardDialog
          open={claimMilestone != null}
          memberId={memberId}
          memberName={summary.name}
          milestone={claimRewardRow.milestone}
          rewardName={claimRewardRow.name}
          stampCount={summary.stampCount}
          services={services}
          servicesError={servicesError}
          onOpenChange={(open) => {
            if (!open) setClaimMilestone(null);
          }}
          onClaimed={claimed}
        />
      ) : null}
      <AlertDialog open={rotateOpen} onOpenChange={(next) => !rotatePending && setRotateOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ganti link kartu?</AlertDialogTitle>
            <AlertDialogDescription>Link lama langsung mati. Customer perlu link yang baru.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rotatePending}>Batal</AlertDialogCancel>
            <Button type="button" disabled={rotatePending} onClick={rotateLink}>
              {rotatePending ? "Mengganti…" : "Ya, ganti link"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
