import type { BusinessEntityType, KycDocumentType } from "./schemas";
import type { KycUploadPolicy } from "./kyc-policy";

export interface OnboardingStatusHistoryDTO {
  id: string;
  oldStatus: string | null;
  newStatus: string;
  reason: string | null;
  createdAt: string;
}

export interface KycDocumentDTO {
  id: string;
  shopId: string;
  applicationId: string | null;
  documentType: KycDocumentType;
  documentTitle: string | null;
  documentReference: string | null;
  storageBucket: string;
  retrievalPath: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  status: "uploaded" | "archived";
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OnboardingApplicationDTO {
  id: string;
  shopId: string;
  currentStep: number;
  applicationState: string;
  legalBusinessName: string | null;
  tradeDisplayName: string;
  businessEntityType: BusinessEntityType | null;
  gstin: string | null;
  pan: string | null;
  bisHallmarkLicense: string | null;
  bisHallmarkAuthority: string | null;
  bisHallmarkValidUntil: string | null;
  registeredAddressLine1: string | null;
  registeredAddressLine2: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  contactPersonName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  websiteUrl: string | null;
  businessSummary: string | null;
  onboardingNotes: string | null;
  declarationAccepted: boolean;
  declarationAcceptedAt: string | null;
  draftSavedAt: string;
  submittedAt: string | null;
}

export interface ShopOnboardingWorkspaceDTO {
  shop: {
    id: string;
    slug: string;
    displayName: string;
    legalName: string | null;
    verificationStatus: string;
    sellingStatus: string;
    locality: string | null;
    address: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    website: string | null;
    description: string | null;
  };
  callerRole: string;
  canEditOnboarding: boolean;
  isEditableStatus: boolean;
  application: OnboardingApplicationDTO;
  documents: KycDocumentDTO[];
  statusHistory: OnboardingStatusHistoryDTO[];
  policy: KycUploadPolicy;
}

