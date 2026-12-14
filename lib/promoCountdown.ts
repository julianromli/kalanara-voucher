import "server-only";

import { getAnnouncementSettings } from "@/lib/announcementSettings";
import { isAnnouncementCountdownEnabled } from "@/lib/site-settings";

/**
 * The promo end time shared by every on-page countdown. It is the same value
 * as the announcement bar countdown (admin CRM), so one setting drives all of
 * them. Returns null when the countdown is off or the date is missing/invalid.
 */
export async function getPromoCountdownEndAt(): Promise<string | null> {
  const settings = await getAnnouncementSettings().catch((error) => {
    console.error("Error loading promo countdown settings:", error);
    return null;
  });
  if (!settings || !isAnnouncementCountdownEnabled(settings.countdownEnabled)) {
    return null;
  }
  const endAt = settings.countdownEndAt?.trim();
  if (!endAt || Number.isNaN(new Date(endAt).getTime())) {
    return null;
  }
  return endAt;
}
