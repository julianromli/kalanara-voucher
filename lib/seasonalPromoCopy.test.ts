import { describe, expect, it } from "vitest";
import {
  DEFAULT_BUNDLE_COPY,
  getBundleCopy,
  getSharePreviewCopy,
} from "@/lib/seasonalPromoCopy";

const NEW_YEAR_END = "2027-01-03T16:59:00.000Z"; // 3 Januari 2027, 23.59 WIB

describe("seasonal promo copy", () => {
  it("uses the new year wording while the 1.1 countdown is on", () => {
    expect(getBundleCopy(NEW_YEAR_END).title).toBe("Bekal me time 2027");
    expect(getSharePreviewCopy(NEW_YEAR_END)?.title).toContain("Tahun Baru 2027");
  });

  it.each([null, undefined, "", "bukan tanggal", "2026-12-15T16:59:00.000Z", "2027-02-02T16:59:00.000Z"])(
    "keeps the default wording for %s",
    (endAt) => {
      expect(getBundleCopy(endAt)).toBe(DEFAULT_BUNDLE_COPY);
      expect(getSharePreviewCopy(endAt)).toBeNull();
    }
  );
});
