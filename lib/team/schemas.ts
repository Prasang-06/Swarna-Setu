import { z } from "zod";
import type { ErrorIssue } from "@/lib/errors/app-error";

export const ASSIGNABLE_ROLE_INPUT_VALUES = ["MANAGER", "STAFF", "manager", "staff"] as const;

export const createTeamInvitationSchema = z.object({
  email: z
    .string({ required_error: "Staff email address is required." })
    .trim()
    .email("Enter a valid email address for the invited team member.")
    .max(320, "Email address must not exceed 320 characters."),
  role: z.enum(ASSIGNABLE_ROLE_INPUT_VALUES, {
    errorMap: () => ({
      message: "Invited role must strictly be MANAGER or STAFF. Owner authority cannot be invited.",
    }),
  }),
});

export const changeTeamMemberRoleSchema = z.object({
  role: z.enum(ASSIGNABLE_ROLE_INPUT_VALUES, {
    errorMap: () => ({
      message: "Team role can only be changed between MANAGER and STAFF.",
    }),
  }),
});

export const revokeTeamMembershipSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500, "Revocation reason must not exceed 500 characters.")
    .optional(),
});

export const acceptTeamInvitationSchema = z.object({
  token: z
    .string({ required_error: "Invitation token is required." })
    .trim()
    .min(20, "Invitation token is invalid or malformed.")
    .max(256, "Invitation token is invalid or malformed.")
    .regex(/^[A-Za-z0-9_-]+$/, "Invitation token format is invalid."),
});

export function mapZodTeamIssues(issues: z.ZodIssue[]): ErrorIssue[] {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "team",
    code: "INVALID_FIELD",
    message: issue.message,
  }));
}

