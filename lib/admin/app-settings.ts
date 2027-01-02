/** Client-safe limits of the app_settings columns (migration 046). */

export interface AppSettings {
  pendingOrderExpiryHours: number;
  memberMinAgeYears: number;
}

export const APP_SETTING_LIMITS: Record<keyof AppSettings, { min: number; max: number }> = {
  pendingOrderExpiryHours: { min: 1, max: 720 },
  memberMinAgeYears: { min: 0, max: 21 },
};

export function isValidAppSetting(key: keyof AppSettings, value: unknown): value is number {
  const { min, max } = APP_SETTING_LIMITS[key];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}
