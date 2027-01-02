"use client";

import Link from "next/link";
import { AdminPageBody } from "@/components/admin/admin-page";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import {
  RewardSettingsForm,
  type RewardDraft,
} from "@/components/admin/members/reward-settings-form";
import { SignupQrPanel } from "@/components/admin/members/signup-qr-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { MemberTier } from "@/lib/membership/rules";

interface MemberSettingsClientProps {
  rewards: RewardDraft[];
  rewardLoadError: boolean;
  tiers?: MemberTier[];
  signupQr: {
    url: string;
    createdAt: string;
    monthCount: number;
    recent: Array<{ id: string; name: string; createdAt: string; stampCount: number }>;
  } | null;
}

export function MemberSettingsClient({
  rewards,
  rewardLoadError,
  tiers,
  signupQr,
}: MemberSettingsClientProps) {
  return (
    <>
      <DashboardHeader title="Pengaturan member" showActions={false} />
      <AdminPageBody>
        <p className="text-sm text-muted-foreground">
          <Link href="/admin/members" className="underline">
            Member
          </Link>
        </p>
        <Tabs defaultValue="reward" className="gap-4">
          <TabsList aria-label="Pengaturan member">
            <TabsTrigger value="reward">Reward</TabsTrigger>
            <TabsTrigger value="qr">QR daftar sendiri</TabsTrigger>
          </TabsList>
          {/* forceMount keeps unsaved reward edits while the QR tab is open. */}
          <TabsContent value="reward" forceMount className="data-[state=inactive]:hidden">
            <RewardSettingsForm
              // A retry after a failed load remounts with the fresh rows.
              key={rewardLoadError ? "error" : "ok"}
              initialRows={rewards}
              loadError={rewardLoadError}
              tiers={tiers}
            />
          </TabsContent>
          <TabsContent value="qr" forceMount className="data-[state=inactive]:hidden">
            {signupQr ? (
              <SignupQrPanel {...signupQr} />
            ) : (
              <p className="text-sm text-destructive" role="alert">QR daftar sendiri gagal dimuat. Muat ulang halaman ini.</p>
            )}
          </TabsContent>
        </Tabs>
      </AdminPageBody>
    </>
  );
}
