import { z } from "zod";
import { WEEK_DAY_VALUES, type DayOfWeek, type OperatingHourEntryDTO } from "./types";

export const WEEK_DAY_METADATA: ReadonlyArray<{
  dayOfWeek: DayOfWeek;
  dayOrder: number;
  label: string;
  shortLabel: string;
}> = [
  { dayOfWeek: "monday", dayOrder: 1, label: "Monday", shortLabel: "Mon" },
  { dayOfWeek: "tuesday", dayOrder: 2, label: "Tuesday", shortLabel: "Tue" },
  { dayOfWeek: "wednesday", dayOrder: 3, label: "Wednesday", shortLabel: "Wed" },
  { dayOfWeek: "thursday", dayOrder: 4, label: "Thursday", shortLabel: "Thu" },
  { dayOfWeek: "friday", dayOrder: 5, label: "Friday", shortLabel: "Fri" },
  { dayOfWeek: "saturday", dayOrder: 6, label: "Saturday", shortLabel: "Sat" },
  { dayOfWeek: "sunday", dayOrder: 7, label: "Sunday", shortLabel: "Sun" },
];

export const DAY_META_BY_KEY = new Map(
  WEEK_DAY_METADATA.map((item) => [item.dayOfWeek, item])
);

export const TIME_24H_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export const emptyStringToNull = (val: unknown) => {
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed === "" ? null : trimmed;
  }
  return val;
};

export function createClosedWeeklyHours(): OperatingHourEntryDTO[] {
  return WEEK_DAY_METADATA.map((meta) => ({
    dayOfWeek: meta.dayOfWeek,
    dayOrder: meta.dayOrder,
    label: meta.label,
    isOpen: false,
    openTime: null,
    closeTime: null,
  }));
}

export function normalizeOperatingHoursForDisplay(
  rawRows?: Array<{
    dayOfWeek: string;
    dayOrder: number;
    isOpen: boolean;
    openTime: string | null;
    closeTime: string | null;
  }> | null
): OperatingHourEntryDTO[] {
  if (!rawRows || rawRows.length === 0) {
    return [];
  }

  const byDay = new Map<string, (typeof rawRows)[number]>();
  for (const r of rawRows) {
    byDay.set(r.dayOfWeek, r);
  }

  return WEEK_DAY_METADATA.map((meta) => {
    const match = byDay.get(meta.dayOfWeek);
    return {
      dayOfWeek: meta.dayOfWeek,
      dayOrder: meta.dayOrder,
      label: meta.label,
      isOpen: Boolean(match?.isOpen),
      openTime: match?.isOpen ? match.openTime ?? null : null,
      closeTime: match?.isOpen ? match.closeTime ?? null : null,
    };
  });
}

export function normalizeOperatingHoursForForm(
  persisted?: OperatingHourEntryDTO[] | null
): OperatingHourEntryDTO[] {
  if (!persisted || persisted.length === 0) {
    return createClosedWeeklyHours();
  }

  const byDay = new Map(persisted.map((h) => [h.dayOfWeek, h]));
  return WEEK_DAY_METADATA.map((meta) => {
    const entry = byDay.get(meta.dayOfWeek);
    return {
      dayOfWeek: meta.dayOfWeek,
      dayOrder: meta.dayOrder,
      label: meta.label,
      isOpen: Boolean(entry?.isOpen),
      openTime: entry?.isOpen ? entry.openTime ?? null : null,
      closeTime: entry?.isOpen ? entry.closeTime ?? null : null,
    };
  });
}

export function formatOperatingHoursSummary(entry: {
  isOpen: boolean;
  openTime: string | null;
  closeTime: string | null;
}): string {
  if (!entry.isOpen || !entry.openTime || !entry.closeTime) {
    return "Closed";
  }
  return `${entry.openTime} – ${entry.closeTime}`;
}

export const operatingHourInputSchema = z
  .object({
    dayOfWeek: z.enum(WEEK_DAY_VALUES),
    isOpen: z.boolean(),
    openTime: z.preprocess(emptyStringToNull, z.string().nullable().optional()),
    closeTime: z.preprocess(emptyStringToNull, z.string().nullable().optional()),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!val.isOpen) {
      if (val.openTime !== null && val.openTime !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["openTime"],
          message: "Opening time must be omitted when showroom is marked closed.",
        });
      }
      if (val.closeTime !== null && val.closeTime !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["closeTime"],
          message: "Closing time must be omitted when showroom is marked closed.",
        });
      }
      return;
    }

    if (!val.openTime || !TIME_24H_REGEX.test(val.openTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["openTime"],
        message: "Select a valid 24-hour opening time (HH:mm).",
      });
    }
    if (!val.closeTime || !TIME_24H_REGEX.test(val.closeTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closeTime"],
        message: "Select a valid 24-hour closing time (HH:mm).",
      });
    }
    if (
      val.openTime &&
      val.closeTime &&
      TIME_24H_REGEX.test(val.openTime) &&
      TIME_24H_REGEX.test(val.closeTime) &&
      val.closeTime <= val.openTime
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closeTime"],
        message: "Closing time must be strictly after opening time.",
      });
    }
  })
  .transform((val) => {
    const meta = DAY_META_BY_KEY.get(val.dayOfWeek)!;
    return {
      dayOfWeek: val.dayOfWeek,
      dayOrder: meta.dayOrder,
      label: meta.label,
      isOpen: val.isOpen,
      openTime: val.isOpen ? val.openTime ?? null : null,
      closeTime: val.isOpen ? val.closeTime ?? null : null,
    };
  });

export const weeklyOperatingHoursSchema = z
  .array(operatingHourInputSchema)
  .superRefine((entries, ctx) => {
    const seen = new Set<DayOfWeek>();
    for (let i = 0; i < entries.length; i++) {
      const day = entries[i].dayOfWeek;
      if (seen.has(day)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [i, "dayOfWeek"],
          message: `Duplicate schedule entry for ${DAY_META_BY_KEY.get(day)?.label ?? day}.`,
        });
      }
      seen.add(day);
    }

    const missing = WEEK_DAY_VALUES.filter((d) => !seen.has(d));
    if (missing.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message: `Weekly operating hours must include all 7 days (missing: ${missing.join(", ")}).`,
      });
    }
  })
  .transform((entries) => {
    return [...entries].sort((a, b) => a.dayOrder - b.dayOrder);
  });

const customerServicePhoneSchema = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .max(24, "Customer service phone must not exceed 24 characters.")
    .refine((val) => {
      const digits = val.replace(/\D/g, "");
      return digits.length >= 10 && digits.length <= 15 && /^[+\d][\d\s()-]{8,23}$/.test(val);
    }, "Enter a valid customer service phone number (10 to 15 digits).")
    .nullable()
    .optional()
);

const websiteUrlSchema = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .max(255, "Website URL must not exceed 255 characters.")
    .url("Enter a valid website URL (e.g. https://yourshowroom.com).")
    .refine(
      (url) => /^https?:\/\//i.test(url),
      "Website URL must begin with http:// or https://."
    )
    .nullable()
    .optional()
);

export const shopProfileUpdateSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(2, "Showroom display name must be at least 2 characters.")
      .max(120, "Showroom display name must not exceed 120 characters.")
      .optional(),
    legalName: z.preprocess(
      emptyStringToNull,
      z.string().max(200, "Registered legal name must not exceed 200 characters.").nullable().optional()
    ),
    description: z.preprocess(
      emptyStringToNull,
      z
        .string()
        .max(3000, "Brand biography must not exceed 3,000 characters.")
        .nullable()
        .optional()
    ),
    contactEmail: z.preprocess(
      emptyStringToNull,
      z
        .string()
        .max(160, "Customer service email must not exceed 160 characters.")
        .email("Enter a valid customer service email address.")
        .transform((e) => e.toLowerCase())
        .nullable()
        .optional()
    ),
    contactPhone: customerServicePhoneSchema,
    address: z.preprocess(
      emptyStringToNull,
      z.string().max(500, "Showroom address must not exceed 500 characters.").nullable().optional()
    ),
    locality: z.preprocess(
      emptyStringToNull,
      z.string().max(100, "Showroom locality must not exceed 100 characters.").nullable().optional()
    ),
    website: websiteUrlSchema,
    operatingHours: weeklyOperatingHoursSchema.optional(),
  })
  .strict();

export type ShopProfileUpdateInput = z.infer<typeof shopProfileUpdateSchema>;
export type ShopProfileUpdateRawInput = z.input<typeof shopProfileUpdateSchema>;

