/**
 * Seasonal wording for text that lives in code, not in the admin CRM.
 *
 * It is chosen by the promo end time (the same setting that drives every
 * countdown), so it appears only while the countdown is on and goes away by
 * itself with the next promo. CRM text is still edited in the admin.
 */

export interface BundleCopy {
  eyebrow: string;
  title: string;
  description: string;
}

export interface SharePreviewCopy {
  title: string;
  description: string;
}

/** Wording of the envelope surprise and its floating button on the landing. */
export interface SurpriseCopy {
  /** Year the hero fireworks spell out. */
  year: string;
  teaser: string;
  title: string;
  description: string;
}

interface SeasonalPromo {
  /** First and last end time (exclusive) that belong to this promo, WIB. */
  endsFrom: string;
  endsBefore: string;
  bundles: BundleCopy;
  sharePreview: SharePreviewCopy;
  surprise: SurpriseCopy;
}

export const DEFAULT_BUNDLE_COPY: BundleCopy = {
  eyebrow: "Paling hemat",
  title: "Paket bundle",
  description:
    "Beli beberapa voucher sekaligus, hemat lebih banyak. Bisa dipakai sendiri atau dibagi ke orang tersayang.",
};

const SEASONAL_PROMOS: readonly SeasonalPromo[] = [
  {
    endsFrom: "2027-01-01T00:00:00+07:00",
    endsBefore: "2027-01-05T00:00:00+07:00",
    bundles: {
      eyebrow: "Flash Sale tahun baru",
      title: "Bekal me time 2027",
      description:
        "Beli beberapa voucher sekaligus, hemat sampai 20%. Pakai sendiri atau bagi ke orang tersayang.",
    },
    sharePreview: {
      title: "Flash Sale Tahun Baru 2027 | Kalanara Spa Galaxy Bekasi",
      description:
        "Buka 2027 dengan me time. Diskon 10% semua paket spa, 1–4 Januari. Voucher berlaku 3 bulan, khusus wanita.",
    },
    surprise: {
      year: "2027",
      teaser: "Ada kejutan buat kamu",
      title: "Selamat tahun baru! Ini buat kamu",
      description: "Tiga amplop, tiga cara mulai 2027. Pilih satu, lihat isinya.",
    },
  },
];

function findSeasonalPromo(promoEndAt?: string | null): SeasonalPromo | null {
  if (!promoEndAt) return null;
  const end = new Date(promoEndAt).getTime();
  return (
    SEASONAL_PROMOS.find(
      (promo) =>
        end >= new Date(promo.endsFrom).getTime() &&
        end < new Date(promo.endsBefore).getTime()
    ) ?? null
  );
}

export function getBundleCopy(promoEndAt?: string | null): BundleCopy {
  return findSeasonalPromo(promoEndAt)?.bundles ?? DEFAULT_BUNDLE_COPY;
}

/** Link preview text during a seasonal promo; null keeps the site default. */
export function getSharePreviewCopy(
  promoEndAt?: string | null
): SharePreviewCopy | null {
  return findSeasonalPromo(promoEndAt)?.sharePreview ?? null;
}

/** New-year fireworks and envelope surprise; null outside a seasonal promo. */
export function getSurpriseCopy(promoEndAt?: string | null): SurpriseCopy | null {
  return findSeasonalPromo(promoEndAt)?.surprise ?? null;
}
