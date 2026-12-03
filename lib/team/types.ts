export type StandardShopRole = "OWNER" | "MANAGER" | "STAFF";

export type DbAssignableTeamRole = "manager" | "staff";

export type InvitationState = "PENDING" | "ACCEPTED" | "EXPIRED" | "REVOKED";

export type InviteDeliveryStatus = "provider_unavailable" | "sent" | "failed";

export interface InviteDeliveryReport {
  status: InviteDeliveryStatus;
  provider: string | null;
  attemptedAt: string;
  message: string;
}

export interface TeamMemberDTO {
  membershipId: string;
  shopId: string;
  userId: string;
  displayName: string;
  email: string | null;
  dbRole: string;
  standardRole: StandardShopRole;
  status: string;
  explicitPermissions: string[];
  joinedAt: string;
  isCurrentUser: boolean;
}

export interface TeamInvitationDTO {
  id: string;
  shopId: string;
  invitedEmail: string;
  role: Exclude<StandardShopRole, "OWNER">;
  dbRole: DbAssignableTeamRole;
  status: InvitationState;
  deliveryStatus: InviteDeliveryStatus;
  invitedByName: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TeamWorkspaceDTO {
  shop: {
    id: string;
    slug: string;
    displayName: string;
    verificationStatus: string;
    sellingStatus: string;
  };
  currentUserRole: StandardShopRole;
  canManageTeam: boolean;
  owner: TeamMemberDTO | null;
  members: TeamMemberDTO[];
  invitations: TeamInvitationDTO[];
  deliveryConfigured: boolean;
  decisionNotice: string;
}

export interface AcceptInvitationResultDTO {
  shopId: string;
  shopSlug: string;
  shopDisplayName: string;
  membershipId: string;
  assignedRole: Exclude<StandardShopRole, "OWNER">;
  redirectTo: string;
}

