import type { QuotationDTO } from "@/lib/pricing/types";

export interface SerializedCustomRequestAttachment {
  id: string;
  customRequestId: string;
  retrievalPath: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  caption: string | null;
  status: string;
  createdAt: string;
}

export interface SerializedStatusHistoryEntry {
  id: string;
  entityType: "enquiry" | "custom_request";
  fromStatus: string | null;
  toStatus: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string;
  reason: string | null;
  createdAt: string;
}

export interface SerializedInternalNote {
  id: string;
  enquiryId: string;
  shopId: string;
  authorId: string | null;
  authorName: string | null;
  noteBody: string;
  createdAt: string;
}

export interface SerializedCustomJewelleryRequest {
  id: string;
  referenceNumber: string;
  customerId: string;
  categoryId: string | null;
  categoryName: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  productTypeId: string | null;
  productTypeName: string | null;
  jewelleryType: string | null;
  metalPreference: string | null;
  purityPreference: string | null;
  stonePreference: string | null;
  designDescription: string;
  occasion: string | null;
  approxWeightGrams: number | null;
  weightNotes: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetLabel: string | null;
  currency: string;
  preferredContact: string | null;
  additionalRequirements: string | null;
  isPartial: boolean;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  attachments: SerializedCustomRequestAttachment[];
  linkedEnquiries: Array<{
    id: string;
    referenceNumber: string;
    shopId: string;
    shopName: string;
    shopSlug: string;
    status: string;
    createdAt: string;
  }>;
  statusHistory?: SerializedStatusHistoryEntry[];
}

export interface AssignableShowroomMember {
  membershipId: string;
  userId: string;
  displayName: string;
  email: string | null;
  role: string;
  permissions: string[];
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SerializedNotification {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  title: string;
  safePreview: string;
  targetPath: string;
  deliveryChannel: string;
  deliveryStatus: string;
  readAt: string | null;
  createdAt: string;
}

export interface SerializedNotificationPreference {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  enquiryUpdates: boolean;
  customRequestUpdates: boolean;
  quotationUpdates: boolean;
  updatedAt: string;
}

export interface SerializedEngagementReport {
  id: string;
  enquiryId: string | null;
  enquiryReferenceNumber: string | null;
  customRequestId: string | null;
  customRequestReferenceNumber: string | null;
  shopId: string | null;
  shopName: string | null;
  reportedBy: string;
  reporterName: string | null;
  reporterEmail: string | null;
  reporterRole: string;
  reasonCategory: string;
  details: string;
  status: string;
  adminNotes: string | null;
  resolutionAction: string | null;
  reviewedBy: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  assignedAdminId?: string | null;
  assignedAdminName?: string | null;
  assignedAt?: string | null;
  shopRepeatReportCount?: number;
  reporterRepeatReportCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type CustomerSafeQuotationDTO = QuotationDTO;

