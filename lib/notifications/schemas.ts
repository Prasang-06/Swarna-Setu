import { z } from "zod";
import { BROADCAST_TARGET_AUDIENCES } from "./types";

export const notificationPreferencesInputSchema = z.object({
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  enquiryUpdates: z.boolean(),
  customRequestUpdates: z.boolean(),
  quotationUpdates: z.boolean(),
  orderUpdates: z.boolean().default(true),
  paymentUpdates: z.boolean().default(true),
  inventoryAlerts: z.boolean().default(true),
  moderationAlerts: z.boolean().default(true),
  securityAlerts: z.boolean().default(true),
});

export type NotificationPreferencesInput = z.infer<
  typeof notificationPreferencesInputSchema
>;

export const adminBroadcastInputSchema = z.object({
  targetAudience: z.enum(BROADCAST_TARGET_AUDIENCES),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(120, "Title cannot exceed 120 characters."),
  message: z
    .string()
    .trim()
    .min(5, "Message must be at least 5 characters.")
    .max(3000, "Message cannot exceed 3000 characters."),
  targetPath: z
    .string()
    .trim()
    .max(250, "Target path cannot exceed 250 characters.")
    .optional()
    .nullable()
    .transform((v) => (v === "" ? null : v)),
});

export type AdminBroadcastInput = z.infer<typeof adminBroadcastInputSchema>;

export const processOutboxInputSchema = z.object({
  batchSize: z.number().int().min(1).max(100).default(20),
  maxAttempts: z.number().int().min(1).max(10).default(3),
});

export type ProcessOutboxInput = z.infer<typeof processOutboxInputSchema>;

export const retryOutboxInputSchema = z.object({
  outboxId: z.string().uuid("Invalid outbox identifier."),
});

export type RetryOutboxInput = z.infer<typeof retryOutboxInputSchema>;
