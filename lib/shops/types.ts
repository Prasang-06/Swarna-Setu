export const WEEK_DAY_VALUES = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type DayOfWeek = (typeof WEEK_DAY_VALUES)[number];

export interface OperatingHourEntryDTO {
  dayOfWeek: DayOfWeek;
  dayOrder: number;
  label: string;
  isOpen: boolean;
  openTime: string | null;
  closeTime: string | null;
}

export type ShopBrandingMediaKind = "logo" | "banner";

