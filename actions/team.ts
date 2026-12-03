"use server";

import "server-only";
import { db } from "@/lib/db";
import {
  assertAuthenticatedUser,
  assertShopMember,
  assertShopOwner,
} from "@/lib/auth/action-auth";
import { isShopOwner } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env.server";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { assertCanInviteStaff } from "@/lib/subscriptions/entitlements";
import { logger } from "@/lib/logger";
import {
  DECISION_08_OPEN_NOTICE,
  DEFAULT_INVITATION_EXPIRY_HOURS,
  normalizeEmailAddress,
  parseAssignableTeamRole,
  resolveEffectiveInvitationStatus,
  toStandardShopRole,
} from "@/lib/team/roles";
import {
  acceptTeamInvitationSchema,
  changeTeamMemberRoleSchema,
  createTeamInvitationSchema,
  mapZodTeamIssues,
  revokeTeamMembershipSchema,
} from "@/lib/team/schemas";
import {
  computeInvitationExpiry,
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/team/tokens";
import {
  dispatchInvitationEmail,
  isOutboundEmailConfigured,
} from "@/lib/team/invite-delivery";
import {
  clearAcceptanceFailures,
  enforceAcceptanceAttemptRateLimit,
  enforceInviteResendCooldown,
  enforceShopInviteCreationRateLimit,
  recordAcceptanceFailure,
} from "@/lib/team/rate-limit";
import type {
  AcceptInvitationResultDTO,
  DbAssignableTeamRole,
  InviteDeliveryReport,
  InviteDeliveryStatus,
  TeamInvitationDTO,
  TeamMemberDTO,
  TeamWorkspaceDTO,
} from "@/lib/team/types";
import type { ShopInvitation } from "@prisma/client";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidUuid(value: string, label: string): void {
  if (!value || !UUID_REGEX.test(value)) {
    throw new NotFoundError(label);
  }
}

function getConfiguredInviteExpiryHours(): number {
  const env = getServerEnv();
  if (!env.TEAM_INVITE_EXPIRY_HOURS) {
    return DEFAULT_INVITATION_EXPIRY_HOURS;
  }
  const parsed = Number.parseInt(env.TEAM_INVITE_EXPIRY_HOURS, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_INVITATION_EXPIRY_HOURS;
  }
  return parsed;
}

/**
 * Redacted DTO serializer for `shop_invitations`.
 * STRICT INVARIANT: Never exposes `tokenHash` or any raw invitation token.
 */
function serializeInvitation(
  inv: ShopInvitation & { inviter?: { displayName: string | null } | null },
  now: Date = new Date()
): TeamInvitationDTO {
  const dbRole: DbAssignableTeamRole = inv.role === "manager" ? "manager" : "staff";
  return {
    id: inv.id,
    shopId: inv.shopId,
    invitedEmail: inv.invitedEmail,
    role: dbRole === "manager" ? "MANAGER" : "STAFF",
    dbRole,
    status: resolveEffectiveInvitationStatus(inv.status, inv.expiresAt, now),
    deliveryStatus: (inv.deliveryStatus as InviteDeliveryStatus) || "provider_unavailable",
    invitedByName: inv.inviter?.displayName ?? null,
    expiresAt: inv.expiresAt.toISOString(),
    acceptedAt: inv.acceptedAt ? inv.acceptedAt.toISOString() : null,
    revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
    createdAt: inv.createdAt.toISOString(),
    updatedAt: inv.updatedAt.toISOString(),
  };
}

/**
 * Jeweller Portal: Loads the active showroom team roster and (strictly for the
 * Showroom Owner) redacted pending/historical invitation records.
 */
export async function getShopTeamWorkspaceAction(
  shopId: string
): Promise<ActionResponse<TeamWorkspaceDTO>> {
  try {
    const session = await assertShopMember(shopId);
    assertValidUuid(shopId, "Showroom");

    const ownerAuthority = isShopOwner(session, shopId);

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        slug: true,
        displayName: true,
        verificationStatus: true,
        sellingStatus: true,
      },
    });

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    const activeMemberships = await db.shopMembership.findMany({
      where: {
        shopId,
        status: "active",
        revokedAt: null,
        user: {
          accountStatus: "active",
        },
      },
      orderBy: [{ joinedAt: "asc" }],
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
          },
        },
        permissions: {
          include: {
            permission: {
              select: { code: true },
            },
          },
        },
      },
    });

    const mappedMembers: TeamMemberDTO[] = activeMemberships.map((m) => ({
      membershipId: m.id,
      shopId: m.shopId,
      userId: m.userId,
      displayName: m.user.displayName || m.user.email?.split("@")[0] || "Showroom Member",
      email: m.user.email ?? null,
      dbRole: m.role,
      standardRole: toStandardShopRole(m.role),
      status: m.status,
      explicitPermissions: m.permissions
        .map((p) => p.permission.code)
        .sort((a, b) => a.localeCompare(b)),
      joinedAt: m.joinedAt.toISOString(),
      isCurrentUser: m.userId === session.user.id,
    }));

    const owner = mappedMembers.find((m) => m.standardRole === "OWNER") ?? null;
    const nonOwnerMembers = mappedMembers.filter((m) => m.standardRole !== "OWNER");

    const currentMembership = mappedMembers.find((m) => m.isCurrentUser);
    const currentUserRole = currentMembership?.standardRole ?? "STAFF";

    const invitationRows = ownerAuthority
      ? await db.shopInvitation.findMany({
          where: { shopId },
          orderBy: [{ createdAt: "desc" }],
          take: 50,
          include: {
            inviter: {
              select: { displayName: true },
            },
          },
        })
      : [];

    const now = new Date();

    return successResponse({
      shop,
      currentUserRole,
      canManageTeam: ownerAuthority,
      owner,
      members: nonOwnerMembers,
      invitations: invitationRows.map((row) => serializeInvitation(row, now)),
      deliveryConfigured: isOutboundEmailConfigured(),
      decisionNotice: DECISION_08_OPEN_NOTICE,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Owner-Only: Creates a secure cryptographic staff invitation (`MANAGER` or `STAFF`)
 * with hashed token storage and honest outbound email reporting.
 */
export async function createTeamInvitationAction(
  shopId: string,
  input: unknown
): Promise<ActionResponse<{ invitation: TeamInvitationDTO; delivery: InviteDeliveryReport }>> {
  try {
    const session = await assertShopOwner(shopId);
    assertValidUuid(shopId, "Showroom");
    await assertCanInviteStaff(shopId);

    const parsed = createTeamInvitationSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Please check the invited email address and assigned role.",
        mapZodTeamIssues(parsed.error.issues)
      );
    }

    const dbRole = parseAssignableTeamRole(parsed.data.role);
    if (!dbRole) {
      throw new ValidationError(
        "Invited role must strictly be MANAGER or STAFF. Owner authority cannot be delegated via invitations."
      );
    }

    const invitedEmail = normalizeEmailAddress(parsed.data.email);
    const actorEmail = session.user.email
      ? normalizeEmailAddress(session.user.email)
      : session.profile?.email
      ? normalizeEmailAddress(session.profile.email)
      : null;

    if (actorEmail && invitedEmail === actorEmail) {
      throw new ConflictError("You already hold active Showroom Owner access for this showroom.");
    }

    await enforceShopInviteCreationRateLimit(shopId);

    const now = new Date();
    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const expiresAt = computeInvitationExpiry(getConfiguredInviteExpiryHours(), now);

    const txResult = await db.$transaction(async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { id: shopId },
        select: { id: true, displayName: true },
      });
      if (!shop) {
        throw new NotFoundError("Showroom");
      }

      // Prevent duplicate active membership in the same showroom
      const existingActiveMember = await tx.shopMembership.findFirst({
        where: {
          shopId,
          status: "active",
          revokedAt: null,
          user: {
            email: {
              equals: invitedEmail,
              mode: "insensitive",
            },
          },
        },
        select: { id: true },
      });

      if (existingActiveMember) {
        throw new ConflictError(
          "An active showroom member is already registered with this email address."
        );
      }

      // Expire any elapsed pending invitations for this (shopId, invitedEmail) before duplicate check
      await tx.shopInvitation.updateMany({
        where: {
          shopId,
          invitedEmail,
          status: "pending",
          expiresAt: { lte: now },
        },
        data: { status: "expired" },
      });

      // Prevent duplicate pending unexpired invitations
      const existingPending = await tx.shopInvitation.findFirst({
        where: {
          shopId,
          invitedEmail,
          status: "pending",
          expiresAt: { gt: now },
        },
        select: { id: true },
      });

      if (existingPending) {
        throw new ConflictError(
          "A pending invitation already exists for this email address. Resend or cancel it instead."
        );
      }

      const created = await tx.shopInvitation.create({
        data: {
          shopId,
          invitedEmail,
          role: dbRole,
          tokenHash,
          status: "pending",
          deliveryStatus: "provider_unavailable",
          invitedBy: session.user.id,
          expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "owner",
          action: "team.invitation.create",
          entityType: "shop_invitation",
          entityId: created.id,
          shopId,
          reason: `Invited ${invitedEmail} as ${dbRole.toUpperCase()}`,
          afterState: {
            invitedEmail,
            role: dbRole,
            status: "pending",
            expiresAt: expiresAt.toISOString(),
          },
        },
      });

      return { created, shop };
    });

    const delivery = await dispatchInvitationEmail({
      invitationId: txResult.created.id,
      shopId,
      shopDisplayName: txResult.shop.displayName,
      invitedEmail,
      role: dbRole === "manager" ? "MANAGER" : "STAFF",
      invitedByName: session.profile?.displayName || "Showroom Owner",
      expiresAt,
      rawToken,
    });

    const updatedInvite =
      delivery.status !== txResult.created.deliveryStatus
        ? await db.shopInvitation.update({
            where: { id: txResult.created.id },
            data: { deliveryStatus: delivery.status },
            include: { inviter: { select: { displayName: true } } },
          })
        : {
            ...txResult.created,
            inviter: { displayName: session.profile?.displayName ?? null },
          };

    logger.info("Created showroom team invitation", {
      shopId,
      invitationId: updatedInvite.id,
      role: dbRole,
      deliveryStatus: delivery.status,
      actorUserId: session.user.id,
    });

    return successResponse({
      invitation: serializeInvitation(updatedInvite),
      delivery,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Owner-Only: Rotates cryptographic token hash, extends expiry, and re-attempts
 * outbound delivery for a currently pending invitation.
 */
export async function resendTeamInvitationAction(
  shopId: string,
  invitationId: string
): Promise<ActionResponse<{ invitation: TeamInvitationDTO; delivery: InviteDeliveryReport }>> {
  try {
    const session = await assertShopOwner(shopId);
    assertValidUuid(shopId, "Showroom");
    assertValidUuid(invitationId, "Team invitation");

    const now = new Date();
    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const expiresAt = computeInvitationExpiry(getConfiguredInviteExpiryHours(), now);

    const txResult = await db.$transaction(async (tx) => {
      const existing = await tx.shopInvitation.findFirst({
        where: { id: invitationId, shopId },
        include: {
          shop: { select: { id: true, displayName: true } },
        },
      });

      if (!existing) {
        throw new NotFoundError("Team invitation");
      }

      if (existing.status === "accepted") {
        throw new ConflictError("This invitation has already been accepted.");
      }

      if (existing.status === "revoked") {
        throw new ConflictError("Revoked invitations cannot be resent. Issue a new invitation.");
      }

      enforceInviteResendCooldown(existing.updatedAt, now);

      const alreadyMember = await tx.shopMembership.findFirst({
        where: {
          shopId,
          status: "active",
          revokedAt: null,
          user: {
            email: {
              equals: existing.invitedEmail,
              mode: "insensitive",
            },
          },
        },
        select: { id: true },
      });

      if (alreadyMember) {
        throw new ConflictError("This user is already an active member of this showroom.");
      }

      const updated = await tx.shopInvitation.update({
        where: { id: existing.id },
        data: {
          tokenHash,
          status: "pending",
          expiresAt,
          deliveryStatus: "provider_unavailable",
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "owner",
          action: "team.invitation.resend",
          entityType: "shop_invitation",
          entityId: updated.id,
          shopId,
          reason: `Rotated token and resent invitation for ${updated.invitedEmail}`,
          beforeState: {
            status: existing.status,
            expiresAt: existing.expiresAt.toISOString(),
          },
          afterState: {
            status: "pending",
            expiresAt: expiresAt.toISOString(),
          },
        },
      });

      return { updated, shop: existing.shop };
    });

    const dbRole: DbAssignableTeamRole = txResult.updated.role === "manager" ? "manager" : "staff";
    const delivery = await dispatchInvitationEmail({
      invitationId: txResult.updated.id,
      shopId,
      shopDisplayName: txResult.shop.displayName,
      invitedEmail: txResult.updated.invitedEmail,
      role: dbRole === "manager" ? "MANAGER" : "STAFF",
      invitedByName: session.profile?.displayName || "Showroom Owner",
      expiresAt,
      rawToken,
    });

    const finalInvite =
      delivery.status !== txResult.updated.deliveryStatus
        ? await db.shopInvitation.update({
            where: { id: txResult.updated.id },
            data: { deliveryStatus: delivery.status },
            include: { inviter: { select: { displayName: true } } },
          })
        : {
            ...txResult.updated,
            inviter: { displayName: session.profile?.displayName ?? null },
          };

    logger.info("Resent showroom team invitation", {
      shopId,
      invitationId: finalInvite.id,
      deliveryStatus: delivery.status,
      actorUserId: session.user.id,
    });

    return successResponse({
      invitation: serializeInvitation(finalInvite),
      delivery,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Owner-Only: Cancels/revokes a pending invitation so its token can never be accepted.
 */
export async function cancelTeamInvitationAction(
  shopId: string,
  invitationId: string
): Promise<ActionResponse<TeamInvitationDTO>> {
  try {
    const session = await assertShopOwner(shopId);
    assertValidUuid(shopId, "Showroom");
    assertValidUuid(invitationId, "Team invitation");

    const now = new Date();

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.shopInvitation.findFirst({
        where: { id: invitationId, shopId },
      });

      if (!existing) {
        throw new NotFoundError("Team invitation");
      }

      if (existing.status === "accepted") {
        throw new ConflictError(
          "Accepted invitations cannot be cancelled. Revoke the member's access instead."
        );
      }

      if (existing.status === "revoked") {
        throw new ConflictError("This invitation has already been cancelled.");
      }

      if (existing.status === "expired" || now.getTime() >= existing.expiresAt.getTime()) {
        throw new ConflictError("Expired invitations are already inactive.");
      }

      const revoked = await tx.shopInvitation.update({
        where: { id: existing.id },
        data: {
          status: "revoked",
          revokedAt: now,
          revokedBy: session.user.id,
        },
        include: {
          inviter: { select: { displayName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "owner",
          action: "team.invitation.revoke",
          entityType: "shop_invitation",
          entityId: revoked.id,
          shopId,
          reason: `Cancelled pending invitation for ${revoked.invitedEmail}`,
          beforeState: { status: existing.status },
          afterState: { status: "revoked", revokedAt: now.toISOString() },
        },
      });

      return revoked;
    });

    logger.info("Cancelled showroom team invitation", {
      shopId,
      invitationId: updated.id,
      actorUserId: session.user.id,
    });

    return successResponse(serializeInvitation(updated, now));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Owner-Only: Changes a non-owner active member's standardized role (`MANAGER` <-> `STAFF`).
 * Strictly blocks modifying owners, self-modification, or elevating to `OWNER`.
 */
export async function changeTeamMemberRoleAction(
  shopId: string,
  membershipId: string,
  input: unknown
): Promise<ActionResponse<TeamMemberDTO>> {
  try {
    const session = await assertShopOwner(shopId);
    assertValidUuid(shopId, "Showroom");
    assertValidUuid(membershipId, "Team membership");

    const parsed = changeTeamMemberRoleSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid team role update.",
        mapZodTeamIssues(parsed.error.issues)
      );
    }

    const nextDbRole = parseAssignableTeamRole(parsed.data.role);
    if (!nextDbRole) {
      throw new ValidationError(
        "Team roles can only be assigned as MANAGER or STAFF. Owner authority cannot be assigned here."
      );
    }

    const updated = await db.$transaction(async (tx) => {
      const target = await tx.shopMembership.findFirst({
        where: { id: membershipId, shopId },
        include: {
          user: { select: { id: true, displayName: true, email: true } },
          permissions: { include: { permission: { select: { code: true } } } },
        },
      });

      if (!target) {
        throw new NotFoundError("Team membership");
      }

      if (target.role === "owner") {
        throw new ForbiddenError(
          "Showroom Owner authority cannot be reassigned or demoted through team management."
        );
      }

      if (target.userId === session.user.id) {
        throw new ForbiddenError("You cannot modify your own showroom membership role.");
      }

      if (target.status !== "active" || target.revokedAt !== null) {
        throw new ConflictError("Only active team members can have their role updated.");
      }

      if (target.role === nextDbRole) {
        return target;
      }

      const saved = await tx.shopMembership.update({
        where: { id: target.id },
        data: { role: nextDbRole },
        include: {
          user: { select: { id: true, displayName: true, email: true } },
          permissions: { include: { permission: { select: { code: true } } } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "owner",
          action: "team.member.role_change",
          entityType: "shop_membership",
          entityId: saved.id,
          shopId,
          reason: `Changed ${target.user.email || target.userId} role from ${target.role} to ${nextDbRole}`,
          beforeState: { role: target.role, userId: target.userId },
          afterState: { role: saved.role, userId: saved.userId },
        },
      });

      return saved;
    });

    logger.info("Updated team member role", {
      shopId,
      membershipId: updated.id,
      role: updated.role,
      actorUserId: session.user.id,
    });

    return successResponse({
      membershipId: updated.id,
      shopId: updated.shopId,
      userId: updated.userId,
      displayName: updated.user.displayName || updated.user.email?.split("@")[0] || "Showroom Member",
      email: updated.user.email ?? null,
      dbRole: updated.role,
      standardRole: toStandardShopRole(updated.role),
      status: updated.status,
      explicitPermissions: updated.permissions
        .map((p) => p.permission.code)
        .sort((a, b) => a.localeCompare(b)),
      joinedAt: updated.joinedAt.toISOString(),
      isCurrentUser: updated.userId === session.user.id,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Owner-Only: Immediately revokes a non-owner team member's access to this showroom,
 * clears their explicit shop permission grants, and writes an immutable audit event.
 * Never affects unrelated shop memberships or the user's Supabase Auth account.
 */
export async function revokeTeamMembershipAction(
  shopId: string,
  membershipId: string,
  input?: unknown
): Promise<ActionResponse<{ membershipId: string; shopId: string; status: "revoked"; revokedAt: string }>> {
  try {
    const session = await assertShopOwner(shopId);
    assertValidUuid(shopId, "Showroom");
    assertValidUuid(membershipId, "Team membership");

    let reason = "Access revoked by Showroom Owner";
    if (input !== undefined && input !== null) {
      const parsedReason = revokeTeamMembershipSchema.safeParse(input);
      if (!parsedReason.success) {
        throw new ValidationError(
          "Invalid revocation reason.",
          mapZodTeamIssues(parsedReason.error.issues)
        );
      }
      if (parsedReason.data.reason) {
        reason = parsedReason.data.reason;
      }
    }

    const now = new Date();

    const result = await db.$transaction(async (tx) => {
      const target = await tx.shopMembership.findFirst({
        where: { id: membershipId, shopId },
        include: {
          user: { select: { id: true, email: true } },
        },
      });

      if (!target) {
        throw new NotFoundError("Team membership");
      }

      if (target.role === "owner") {
        throw new ForbiddenError(
          "Showroom Owner membership cannot be removed or revoked."
        );
      }

      if (target.userId === session.user.id) {
        throw new ForbiddenError("You cannot revoke your own showroom membership.");
      }

      if (target.status === "revoked" || target.revokedAt !== null) {
        throw new ConflictError("This team member's access has already been revoked.");
      }

      // Clear any explicit shop permissions for this membership cleanly on revocation
      await tx.shopMembershipPermission.deleteMany({
        where: { membershipId: target.id },
      });

      const revoked = await tx.shopMembership.update({
        where: { id: target.id },
        data: {
          status: "revoked",
          revokedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "owner",
          action: "team.member.revoke",
          entityType: "shop_membership",
          entityId: revoked.id,
          shopId,
          reason,
          beforeState: {
            userId: target.userId,
            role: target.role,
            status: target.status,
          },
          afterState: {
            userId: target.userId,
            role: target.role,
            status: "revoked",
            revokedAt: now.toISOString(),
          },
        },
      });

      return revoked;
    });

    logger.info("Revoked showroom team membership", {
      shopId,
      membershipId: result.id,
      targetUserId: result.userId,
      actorUserId: session.user.id,
    });

    return successResponse({
      membershipId: result.id,
      shopId: result.shopId,
      status: "revoked",
      revokedAt: (result.revokedAt ?? now).toISOString(),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Invitee-Only: Validates token hash, expiry, pending state, and authenticated
 * email equality, then atomically claims the invitation and creates/reactivates
 * the `(shop_id, user_id)` showroom membership without allowing replay or races.
 */
export async function acceptTeamInvitationAction(
  rawToken: string
): Promise<ActionResponse<AcceptInvitationResultDTO>> {
  let actorRateKey: string | null = null;

  try {
    const session = await assertAuthenticatedUser();
    actorRateKey = session.user.id;
    enforceAcceptanceAttemptRateLimit(actorRateKey);

    const parsed = acceptTeamInvitationSchema.safeParse({ token: rawToken });
    if (!parsed.success) {
      recordAcceptanceFailure(actorRateKey);
      throw new ValidationError(
        "This invitation token is invalid or unavailable.",
        mapZodTeamIssues(parsed.error.issues)
      );
    }

    const authEmailRaw = session.user.email || session.profile?.email;
    if (!authEmailRaw) {
      recordAcceptanceFailure(actorRateKey);
      throw new ForbiddenError(
        "Your signed-in account does not have a verified email address matching an invitation."
      );
    }
    const authenticatedEmail = normalizeEmailAddress(authEmailRaw);

    const now = new Date();
    const tokenHash = hashInvitationToken(parsed.data.token);

    // Pre-check outside write lock for clean non-rolled-back expiration marking if elapsed
    const candidate = await db.shopInvitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        invitedEmail: true,
      },
    });

    if (!candidate) {
      recordAcceptanceFailure(actorRateKey);
      throw new ValidationError("This invitation link is invalid or unavailable.");
    }

    if (candidate.status === "revoked") {
      recordAcceptanceFailure(actorRateKey);
      throw new ConflictError("This invitation was cancelled by the showroom owner.");
    }

    if (candidate.status === "accepted") {
      recordAcceptanceFailure(actorRateKey);
      throw new ConflictError("This invitation has already been accepted.");
    }

    if (candidate.status === "expired" || now.getTime() >= candidate.expiresAt.getTime()) {
      if (candidate.status === "pending") {
        await db.shopInvitation.updateMany({
          where: { id: candidate.id, status: "pending" },
          data: { status: "expired" },
        });
      }
      recordAcceptanceFailure(actorRateKey);
      throw new ConflictError(
        "This invitation has expired. Please ask the showroom owner to resend a fresh invitation."
      );
    }

    if (normalizeEmailAddress(candidate.invitedEmail) !== authenticatedEmail) {
      recordAcceptanceFailure(actorRateKey);
      throw new ForbiddenError(
        "This invitation belongs to a different email address than your signed-in account."
      );
    }

    const acceptedResult = await db.$transaction(async (tx) => {
      const freshInvite = await tx.shopInvitation.findUnique({
        where: { tokenHash },
        include: {
          shop: {
            select: {
              id: true,
              slug: true,
              displayName: true,
            },
          },
        },
      });

      if (!freshInvite) {
        throw new ValidationError("This invitation link is invalid or unavailable.");
      }

      if (freshInvite.status !== "pending" || now.getTime() >= freshInvite.expiresAt.getTime()) {
        throw new ConflictError(
          "This invitation has already been processed, revoked, or expired."
        );
      }

      if (normalizeEmailAddress(freshInvite.invitedEmail) !== authenticatedEmail) {
        throw new ForbiddenError(
          "This invitation belongs to a different email address than your signed-in account."
        );
      }

      // Atomic conditional claim defeats concurrent Promise.all acceptance races cleanly
      const claim = await tx.shopInvitation.updateMany({
        where: {
          id: freshInvite.id,
          status: "pending",
          expiresAt: { gt: now },
        },
        data: {
          status: "accepted",
          acceptedBy: session.user.id,
          acceptedAt: now,
        },
      });

      if (claim.count !== 1) {
        throw new ConflictError(
          "This invitation has already been accepted or is no longer pending."
        );
      }

      const assignedRole: DbAssignableTeamRole =
        freshInvite.role === "manager" ? "manager" : "staff";

      const existingMembership = await tx.shopMembership.findUnique({
        where: {
          shopId_userId: {
            shopId: freshInvite.shopId,
            userId: session.user.id,
          },
        },
      });

      if (existingMembership?.status === "active" && existingMembership.revokedAt === null) {
        throw new ConflictError(
          "Your account already holds an active membership for this showroom."
        );
      }

      let membership;
      if (existingMembership) {
        await tx.shopMembershipPermission.deleteMany({
          where: { membershipId: existingMembership.id },
        });
        membership = await tx.shopMembership.update({
          where: { id: existingMembership.id },
          data: {
            role: assignedRole,
            status: "active",
            revokedAt: null,
            joinedAt: now,
            invitedBy: freshInvite.invitedBy,
          },
        });
      } else {
        membership = await tx.shopMembership.create({
          data: {
            shopId: freshInvite.shopId,
            userId: session.user.id,
            role: assignedRole,
            status: "active",
            revokedAt: null,
            joinedAt: now,
            invitedBy: freshInvite.invitedBy,
          },
        });
      }

      await tx.shopInvitation.update({
        where: { id: freshInvite.id },
        data: {
          acceptedMembershipId: membership.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: assignedRole,
          action: "team.invitation.accept",
          entityType: "shop_membership",
          entityId: membership.id,
          shopId: freshInvite.shopId,
          reason: `Accepted invitation for ${authenticatedEmail} as ${assignedRole.toUpperCase()}`,
          afterState: {
            invitationId: freshInvite.id,
            membershipId: membership.id,
            role: assignedRole,
            status: "active",
          },
        },
      });

      return {
        shopId: freshInvite.shop.id,
        shopSlug: freshInvite.shop.slug,
        shopDisplayName: freshInvite.shop.displayName,
        membershipId: membership.id,
        assignedRole: (assignedRole === "manager" ? "MANAGER" : "STAFF") as "MANAGER" | "STAFF",
        redirectTo: "/seller/dashboard",
      };
    });

    if (actorRateKey) {
      clearAcceptanceFailures(actorRateKey);
    }

    logger.info("Accepted showroom team invitation", {
      shopId: acceptedResult.shopId,
      membershipId: acceptedResult.membershipId,
      assignedRole: acceptedResult.assignedRole,
      actorUserId: session.user.id,
    });

    return successResponse(acceptedResult);
  } catch (error) {
    if (actorRateKey && error instanceof AppError && error.code === "CONFLICT") {
      recordAcceptanceFailure(actorRateKey);
    }
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

