export type BranchStatus = "active" | "inactive";

export interface ShopBranchDTO {
  id: string;
  shopId: string;
  name: string;
  slug: string | null;
  address: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  contactPhone: string | null;
  collectionInstructions: string | null;
  isPrimary: boolean;
  status: BranchStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ShopBranchEligibilitySummary {
  eligible: boolean;
  activeBranchCount: number;
  inactiveBranchCount: number;
  totalBranchCount: number;
  hasPrimaryActiveBranch: boolean;
  reason: string | null;
}

export interface ShopBranchWorkspaceDTO {
  shop: {
    id: string;
    slug: string;
    displayName: string;
    verificationStatus: string;
    sellingStatus: string;
  };
  canManageBranches: boolean;
  branches: ShopBranchDTO[];
  eligibility: ShopBranchEligibilitySummary;
}

