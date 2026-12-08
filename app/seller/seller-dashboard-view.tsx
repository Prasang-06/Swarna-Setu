"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceSwitcher } from "@/components/auth/workspace-switcher";
import { signOutAction, type PortalType } from "@/actions/auth";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Compass,
  Copy,
  CreditCard,
  Crop,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Flag,
  Gem,
  ImagePlus,
  IndianRupee,
  Info,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Package,
  PauseCircle,
  Phone,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import { LoadingState } from "@/components/ui/loading-state";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { ImageCropModal } from "@/components/ui/image-crop-modal";
import { SellerProductModal } from "./seller-product-modal";
import { SellerInventoryModal } from "./seller-inventory-modal";
import { SellerOrdersPanel } from "./components/seller-orders-panel";
import { SellerSubscriptionPanel } from "./components/seller-subscription-panel";
import { SellerAnalyticsPanel } from "./components/seller-analytics-panel";
import { getShopLowStockAlertsAction } from "@/actions/inventory";
import type { LowStockAlertItem } from "@/lib/inventory/atomic";
import {
  archiveProductAction,
  attachProductImageAction,
  attachProductVideoUrlAction,
  bulkProductLifecycleAction,
  deleteUnreferencedDraftAction,
  duplicateProductAction,
  executeBulkCatalogueImportBatchAction,
  getShopCatalogueCapabilitiesAction,
  listShopProductsAction,
  removeProductImageAction,
  removeProductVideoAction,
  reorderProductImagesAction,
  restoreProductAction,
  setPrimaryProductImageAction,
  transitionProductLifecycleAction,
  uploadProductImageAction,
  uploadProductVideoAction,
  validateBulkSpreadsheetImportAction,
  type ListProductsOptions,
  type SerializedCategory,
  type SerializedProduct,
  type SerializedProductVideo,
} from "@/actions/catalogue";
import type { TaxonomyTreeDTO } from "@/lib/taxonomy/types";
import {
  addEnquiryInternalNoteAction,
  assignEnquiryMemberAction,
  listShopEnquiriesWorkspaceAction,
  submitEngagementReportAction,
  updateEnquiryStatusAction,
  type SerializedEnquiry,
} from "@/actions/enquiries";
import {
  getPublicCurrentGoldRatesAction,
  getSellerProductPricingAction,
  recalculateShopProductPriceAction,
  upsertProductPricingProfileAction,
  type PublicGoldRateBoardDTO,
  type SellerProductPricingWorkspaceDTO,
} from "@/actions/pricing";
import {
  issueDraftQuotationAction,
  issueQuotationAction,
  listShopQuotationsAction,
  reviseQuotationAction,
  saveDraftQuotationAction,
  withdrawQuotationAction,
} from "@/actions/quotations";
import {
  listMyNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/actions/notifications";
import type { EnquiryWorkflowStatus } from "@/lib/engagement/state-machine";
import type {
  AssignableShowroomMember,
  PaginatedResult,
  SerializedNotification,
} from "@/lib/engagement/types";
import {
  getSellerShopWorkspaceAction,
  removeShopBrandingImageAction,
  updateShopProfileAction,
  uploadShopBrandingImageAction,
  type SerializedShop,
} from "@/actions/shops";
import {
  createShopBranchAction,
  getShopBranchesWorkspaceAction,
  setPrimaryShopBranchAction,
  setShopBranchStatusAction,
  updateShopBranchAction,
} from "@/actions/branches";
import {
  cancelTeamInvitationAction,
  changeTeamMemberRoleAction,
  createTeamInvitationAction,
  getShopTeamWorkspaceAction,
  resendTeamInvitationAction,
  revokeTeamMembershipAction,
} from "@/actions/team";
import { DECISION_08_OPEN_NOTICE } from "@/lib/team/roles";
import { createTeamInvitationSchema } from "@/lib/team/schemas";
import type {
  InviteDeliveryReport,
  TeamInvitationDTO,
  TeamMemberDTO,
  TeamWorkspaceDTO,
} from "@/lib/team/types";
import { evaluateBranchActivationEligibility } from "@/lib/branches/eligibility";
import { branchCreateSchema, branchUpdateSchema } from "@/lib/branches/schemas";
import type {
  ShopBranchDTO,
  ShopBranchEligibilitySummary,
  ShopBranchWorkspaceDTO,
} from "@/lib/branches/types";
import {
  buildFailedRowsCsv,
  type ImportPreviewResult,
} from "@/lib/catalogue/csv-import";
import type { BulkImageUploadSummary } from "@/lib/catalogue/bulk-image-upload";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";
import type { ProductStatus, ShopCatalogueCapabilities } from "@/lib/catalogue/schemas";
import type {
  MakingChargeType,
  PreferredRateType,
  PricingMode,
  ProductMetalType,
  QuotationDTO,
  SellerPricingProfileDTO,
  WastageType,
} from "@/lib/pricing/types";
import type { OperatingHourEntryDTO, ShopBrandingMediaKind } from "@/lib/shops/types";
import {
  formatOperatingHoursSummary,
  normalizeOperatingHoursForForm,
  shopProfileUpdateSchema,
} from "@/lib/shops/profile-schemas";
import {
  MAX_BRAND_MEDIA_BYTES,
  detectBrandImageMagicMimeType,
  normalizeDeclaredBrandImageMimeType,
} from "@/lib/shops/media-validation";
import {
  emitSessionUpdated,
  exportRowsToCsv,
  formatAvailabilityLabel,
  formatCardPriceInfo,
  formatInrAmount,
  formatProductStatusLabel,
  formatStockModeLabel,
  formatWeightGrams,
  getProductAttribute,
  getProductPathId,
  getProductPrimaryImage,
  getShopMonogram,
  niceDate,
} from "@/lib/catalogue/formatters";

type WorkspaceSection =
  | "overview"
  | "products"
  | "bulk_import"
  | "enquiries"
  | "orders"
  | "branches"
  | "team"
  | "subscription"
  | "analytics"
  | "profile";

export interface SellerMembershipSummary {
  shopId: string;
  role: string;
  shop: {
    id: string;
    slug: string;
    displayName: string;
    verificationStatus: string;
    sellingStatus: string;
  };
}

export interface SellerEnquiriesWorkspaceInitial {
  items: SerializedEnquiry[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: {
    all: number;
    unanswered: number;
    completed: number;
  };
  assignableMembers: AssignableShowroomMember[];
  capabilities: {
    canManageEnquiries: boolean;
    canAssignEnquiries: boolean;
    canManageQuotations: boolean;
  };
}

interface SellerDashboardProps {
  user: {
    id: string;
    displayName: string;
    email: string | null;
    phone?: string | null;
    accountStatus?: string | null;
  };
  availablePortals?: PortalType[];
  memberships: SellerMembershipSummary[];
  initialShop: SerializedShop | null;
  initialShopError: string | null;
  initialBranchesWorkspace?: ShopBranchWorkspaceDTO | null;
  initialBranchesError?: string | null;
  initialTeamWorkspace?: TeamWorkspaceDTO | null;
  initialTeamError?: string | null;
  categories: SerializedCategory[];
  initialTaxonomyTree?: TaxonomyTreeDTO | null;
  initialProducts: SerializedProduct[];
  initialProductsTotal?: number;
  initialProductsTotalPages?: number;
  initialCatalogueCapabilities?: ShopCatalogueCapabilities | null;
  initialProductsError: string | null;
  initialEnquiries: SerializedEnquiry[];
  initialEnquiriesWorkspace?: SellerEnquiriesWorkspaceInitial | null;
  initialEnquiriesError: string | null;
  initialQuotations?: QuotationDTO[];
  initialGoldRates?: PublicGoldRateBoardDTO | null;
  initialNotifications?: (PaginatedResult<SerializedNotification> & { unreadCount: number }) | null;
}

const SECTIONS: Array<{ id: WorkspaceSection; label: string; group: "operations" | "catalogue" | "showroom" | "business"; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Dashboard Overview", group: "operations", icon: LayoutDashboard },
  { id: "orders", label: "Orders & Fulfilment", group: "operations", icon: ShoppingBag },
  { id: "enquiries", label: "Enquiries & Quotations", group: "operations", icon: ClipboardList },
  { id: "products", label: "Catalogue & Media", group: "catalogue", icon: Package },
  { id: "bulk_import", label: "Bulk CSV Import", group: "catalogue", icon: FileSpreadsheet },
  { id: "profile", label: "Showroom Profile", group: "showroom", icon: Store },
  { id: "branches", label: "Branches & Counters", group: "showroom", icon: MapPin },
  { id: "team", label: "Staff & Permissions", group: "showroom", icon: Users },
  { id: "subscription", label: "Subscription & Invoices", group: "business", icon: CreditCard },
  { id: "analytics", label: "Analytics & Exports", group: "business", icon: TrendingUp },
];

const SECTION_GROUPS: Array<{ id: "operations" | "catalogue" | "showroom" | "business"; label: string }> = [
  { id: "operations", label: "Operations" },
  { id: "catalogue", label: "Catalogue & Inventory" },
  { id: "showroom", label: "Store Management" },
  { id: "business", label: "Business Management" },
];

const ENQUIRY_STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "in_review", label: "In Review" },
  { value: "responded", label: "Responded" },
  { value: "quoted", label: "Quotation Shared" },
  { value: "closed", label: "Closed" },
] as const;

function mapShopToProfileForm(shop: SerializedShop | null) {
  return {
    displayName: shop?.displayName ?? "",
    legalName: shop?.legalName ?? "",
    locality: shop?.locality ?? "",
    address: shop?.address ?? "",
    contactPhone: shop?.contactPhone ?? "",
    contactEmail: shop?.contactEmail ?? "",
    website: shop?.website ?? "",
    description: shop?.description ?? "",
  };
}

interface BranchFormState {
  name: string;
  address: string;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  latitude: string;
  longitude: string;
  contactPhone: string;
  collectionInstructions: string;
  isPrimary: boolean;
}

const BLANK_BRANCH_FORM: BranchFormState = {
  name: "",
  address: "",
  locality: "",
  city: "Nagpur",
  state: "Maharashtra",
  pincode: "",
  latitude: "",
  longitude: "",
  contactPhone: "",
  collectionInstructions: "",
  isPrimary: false,
};

function mapBranchToForm(branch: ShopBranchDTO): BranchFormState {
  return {
    name: branch.name,
    address: branch.address ?? "",
    locality: branch.locality ?? "",
    city: branch.city ?? "",
    state: branch.state ?? "",
    pincode: branch.pincode ?? "",
    latitude: branch.latitude !== null ? String(branch.latitude) : "",
    longitude: branch.longitude !== null ? String(branch.longitude) : "",
    contactPhone: branch.contactPhone ?? "",
    collectionInstructions: branch.collectionInstructions ?? "",
    isPrimary: branch.isPrimary,
  };
}

interface PricingFormState {
  pricingMode: PricingMode;
  metalType: ProductMetalType;
  purityCode: string;
  metalFinishNote: string;
  netMetalWeight: string;
  makingChargeType: MakingChargeType;
  makingChargeValue: string;
  wastageType: WastageType;
  wastageValue: string;
  stoneValue: string;
  otherCharges: string;
  otherChargesLabel: string;
  manualSellingPrice: string;
  manualOverrideReason: string;
  preferredRateType: PreferredRateType;
  localPremiumPerGram: string;
  isPricingActive: boolean;
}

const BLANK_PRICING_FORM: PricingFormState = {
  pricingMode: "dynamic_metal",
  metalType: "gold",
  purityCode: "916",
  metalFinishNote: "",
  netMetalWeight: "",
  makingChargeType: "percentage",
  makingChargeValue: "12",
  wastageType: "none",
  wastageValue: "0",
  stoneValue: "0",
  otherCharges: "0",
  otherChargesLabel: "",
  manualSellingPrice: "",
  manualOverrideReason: "",
  preferredRateType: "PLATFORM_DEFAULT",
  localPremiumPerGram: "0",
  isPricingActive: true,
};

interface QuotationFormState {
  pricingMode: "dynamic_metal" | "manual_fixed" | "custom_quote";
  metalType: ProductMetalType;
  purityCode: string;
  metalFinishNote: string;
  netMetalWeight: string;
  makingChargeType: MakingChargeType;
  makingChargeValue: string;
  wastageType: WastageType;
  wastageValue: string;
  stoneValue: string;
  otherCharges: string;
  otherChargesLabel: string;
  localPremiumPerGram: string;
  manualAdjustedTotal: string;
  adjustmentReason: string;
  validityHours: string;
  sellerNotes: string;
  proposedDesignDetails: string;
  allowStaleRateOverride: boolean;
}

const BLANK_QUOTATION_FORM: QuotationFormState = {
  pricingMode: "dynamic_metal",
  metalType: "gold",
  purityCode: "916",
  metalFinishNote: "",
  netMetalWeight: "",
  makingChargeType: "percentage",
  makingChargeValue: "12",
  wastageType: "none",
  wastageValue: "0",
  stoneValue: "0",
  otherCharges: "0",
  otherChargesLabel: "",
  localPremiumPerGram: "0",
  manualAdjustedTotal: "",
  adjustmentReason: "",
  validityHours: "24",
  sellerNotes: "",
  proposedDesignDetails: "",
  allowStaleRateOverride: false,
};

export default function SellerDashboardView({
  user,
  availablePortals = ["seller"],
  memberships,
  initialShop,
  initialShopError,
  initialBranchesWorkspace = null,
  initialBranchesError = null,
  initialTeamWorkspace = null,
  initialTeamError = null,
  categories,
  initialTaxonomyTree = null,
  initialProducts,
  initialProductsTotal,
  initialProductsTotalPages,
  initialCatalogueCapabilities = null,
  initialProductsError,
  initialEnquiries,
  initialEnquiriesWorkspace = null,
  initialEnquiriesError,
  initialQuotations = [],
  initialGoldRates = null,
  initialNotifications = null,
}: SellerDashboardProps) {
  const router = useRouter();
  const { showToast } = useDemoStore();

  const [section, setSection] = useState<WorkspaceSection>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [activeShopId, setActiveShopId] = useState<string>(initialShop?.id ?? memberships[0]?.shopId ?? "");
  const [shop, setShop] = useState<SerializedShop | null>(initialShop);
  const [shopError, setShopError] = useState<string | null>(initialShopError);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);

  const [products, setProducts] = useState<SerializedProduct[]>(initialProducts);
  const [productsTotal, setProductsTotal] = useState<number>(initialProductsTotal ?? initialProducts.length);
  const [productsTotalPages, setProductsTotalPages] = useState<number>(Math.max(1, initialProductsTotalPages ?? 1));
  const [productPage, setProductPage] = useState<number>(1);
  const [productsError, setProductsError] = useState<string | null>(initialProductsError);
  const [productsLoading, setProductsLoading] = useState(false);
  const [catalogueCapabilities, setCatalogueCapabilities] = useState<ShopCatalogueCapabilities | null>(
    initialCatalogueCapabilities
  );

  // Module 07 Seller Enquiries Workspace state
  const [enquiries, setEnquiries] = useState<SerializedEnquiry[]>(
    initialEnquiriesWorkspace?.items ?? initialEnquiries
  );
  const [enquiriesTotalCount, setEnquiriesTotalCount] = useState<number>(
    initialEnquiriesWorkspace?.totalCount ?? initialEnquiries.length
  );
  const [enquiriesPage, setEnquiriesPage] = useState<number>(initialEnquiriesWorkspace?.page ?? 1);
  const [enquiriesTotalPages, setEnquiriesTotalPages] = useState<number>(
    initialEnquiriesWorkspace?.totalPages ?? 1
  );
  const [enquiriesCounts, setEnquiriesCounts] = useState<{
    all: number;
    unanswered: number;
    completed: number;
  }>(
    initialEnquiriesWorkspace?.counts ?? {
      all: initialEnquiries.length,
      unanswered: initialEnquiries.filter((e) => e.status === "pending" || e.status === "in_review").length,
      completed: initialEnquiries.filter((e) => !["pending", "in_review"].includes(e.status)).length,
    }
  );
  const [assignableMembers, setAssignableMembers] = useState<AssignableShowroomMember[]>(
    initialEnquiriesWorkspace?.assignableMembers ?? []
  );
  const [enquiryCapabilities, setEnquiryCapabilities] = useState<{
    canManageEnquiries: boolean;
    canAssignEnquiries: boolean;
    canManageQuotations: boolean;
  }>(
    initialEnquiriesWorkspace?.capabilities ?? {
      canManageEnquiries: memberships[0]?.role === "owner",
      canAssignEnquiries: memberships[0]?.role === "owner",
      canManageQuotations: memberships[0]?.role === "owner",
    }
  );
  const [enquiriesError, setEnquiriesError] = useState<string | null>(initialEnquiriesError);
  const [enquiriesLoading, setEnquiriesLoading] = useState(false);
  const [enquiryBucket, setEnquiryBucket] = useState<"all" | "unanswered" | "completed">("all");
  const [enquiryFilter, setEnquiryFilter] = useState("all");
  const [enquiryTypeFilter, setEnquiryTypeFilter] = useState("all");
  const [enquiryAssigneeFilter, setEnquiryAssigneeFilter] = useState("all");
  const [enquirySearch, setEnquirySearch] = useState("");

  // Seller Notifications Bell & Drawer
  const [sellerNotifications, setSellerNotifications] = useState<SerializedNotification[]>(
    initialNotifications?.items ?? []
  );
  const [sellerUnreadCount, setSellerUnreadCount] = useState<number>(
    initialNotifications?.unreadCount ?? 0
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [quotations, setQuotations] = useState<QuotationDTO[]>(initialQuotations);
  const [goldRates, setGoldRates] = useState<PublicGoldRateBoardDTO | null>(initialGoldRates);

  // Server-side Catalogue Filters & Bulk Selection (Module 05B)
  const [productQuery, setProductQuery] = useState("");
  const [productStatusFilter, setProductStatusFilter] = useState("all");
  const [productCategoryFilter, setProductCategoryFilter] = useState("all");
  const [productAvailabilityFilter, setProductAvailabilityFilter] = useState("all");
  const [productStockFilter, setProductStockFilter] = useState<
    "all" | "low_stock" | "out_of_stock" | "in_stock" | "non_tracked"
  >("all");
  const [productSort, setProductSort] = useState("updated_at:desc");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkNextStatus, setBulkNextStatus] = useState<ProductStatus>("inactive");
  const [bulkReason, setBulkReason] = useState("");
  const [runningBulk, setRunningBulk] = useState(false);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [inventoryProductId, setInventoryProductId] = useState<string | null>(null);
  const [lowStockAlerts, setLowStockAlerts] = useState<LowStockAlertItem[]>([]);

  useEffect(() => {
    if (!activeShopId) return;
    let active = true;
    getShopLowStockAlertsAction(activeShopId)
      .then((res) => {
        if (active && res.success) {
          setLowStockAlerts(res.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeShopId, productsTotal]);

  // Create / Edit product modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<SerializedProduct | null>(null);

  // Pricing Engine modal
  const [pricingProduct, setPricingProduct] = useState<SerializedProduct | null>(null);
  const [pricingWorkspace, setPricingWorkspace] = useState<SellerProductPricingWorkspaceDTO | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingForm, setPricingForm] = useState<PricingFormState>(BLANK_PRICING_FORM);
  const [savingPricing, setSavingPricing] = useState(false);
  const [recalculatingPrice, setRecalculatingPrice] = useState(false);

  // Immutable Quotation modal
  const [quoteEnquiry, setQuoteEnquiry] = useState<SerializedEnquiry | null>(null);
  const [quoteForm, setQuoteForm] = useState<QuotationFormState>(BLANK_QUOTATION_FORM);
  const [editingDraftQuotationId, setEditingDraftQuotationId] = useState<string | null>(null);
  const [issuingQuote, setIssuingQuote] = useState(false);
  const [savingDraftQuote, setSavingDraftQuote] = useState(false);
  const [quoteBusyId, setQuoteBusyId] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Media gallery modal
  const [mediaProductId, setMediaProductId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageAltText, setImageAltText] = useState("");
  const [imageIsPrimary, setImageIsPrimary] = useState(false);
  const [externalImageUrl, setExternalImageUrl] = useState("");
  const mediaFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoTitleInput, setVideoTitleInput] = useState("");
  const [videoUrlInput, setVideoUrlInput] = useState("");
  const videoFileInputRef = useRef<HTMLInputElement>(null);

  // CSV / XLSX / ZIP Bulk Import state
  const [csvContent, setCsvContent] = useState("");
  const [xlsxBase64, setXlsxBase64] = useState<string | null>(null);
  const [csvFileName, setCsvFileName] = useState("");
  const [csvPreview, setCsvPreview] = useState<ImportPreviewResult | null>(null);
  const [validatingCsv, setValidatingCsv] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [forceImportAsDraft, setForceImportAsDraft] = useState(true);
  const [importProgress, setImportProgress] = useState<{
    phase: "products" | "images" | "publishing" | "done";
    completed: number;
    total: number;
    label: string;
  } | null>(null);
  const [bulkZipFile, setBulkZipFile] = useState<File | null>(null);
  const [bulkLooseImages, setBulkLooseImages] = useState<File[]>([]);
  const [availableImageNames, setAvailableImageNames] = useState<string[]>([]);
  const [lastImportSummary, setLastImportSummary] = useState<{
    importedCount: number;
    errorCount: number;
    createdProductIds: string[];
    imageSummary: BulkImageUploadSummary | null;
  } | null>(null);
  const [uploadingBulkImagesOnly, setUploadingBulkImagesOnly] = useState(false);
  const [publishingImportedDrafts, setPublishingImportedDrafts] = useState(false);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const bulkZipInputRef = useRef<HTMLInputElement>(null);
  const bulkImagesInputRef = useRef<HTMLInputElement>(null);

  // Enquiry workspace modal (reply, status, assignee, internal notes, report)
  const [activeEnquiry, setActiveEnquiry] = useState<SerializedEnquiry | null>(null);
  const [enquiryNextStatus, setEnquiryNextStatus] = useState<EnquiryWorkflowStatus>("in_review");
  const [enquiryResponseNote, setEnquiryResponseNote] = useState("");
  const [enquiryStatusReason, setEnquiryStatusReason] = useState("");
  const [savingEnquiry, setSavingEnquiry] = useState(false);
  const [internalNoteInput, setInternalNoteInput] = useState("");
  const [savingInternalNote, setSavingInternalNote] = useState(false);
  const [assigningEnquiry, setAssigningEnquiry] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReasonCategory, setReportReasonCategory] = useState<
    "spam" | "abusive" | "misleading" | "fraud" | "other"
  >("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  // Profile, operating hours & branding form state
  const [profileForm, setProfileForm] = useState(() => mapShopToProfileForm(initialShop));
  const [hoursForm, setHoursForm] = useState<OperatingHourEntryDTO[]>(() =>
    normalizeOperatingHoursForForm(initialShop?.operatingHours)
  );
  const [profileFieldErrors, setProfileFieldErrors] = useState<Record<string, string>>({});
  const [profileBannerError, setProfileBannerError] = useState<string | null>(null);
  const [profileBannerSuccess, setProfileBannerSuccess] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingMediaKind, setUploadingMediaKind] = useState<ShopBrandingMediaKind | null>(null);
  const [cropModalState, setCropModalState] = useState<{
    kind: ShopBrandingMediaKind;
    file: File;
  } | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);

  // Branch & Collection Counter management state
  const [branches, setBranches] = useState<ShopBranchDTO[]>(
    initialBranchesWorkspace?.branches ?? []
  );
  const [branchEligibility, setBranchEligibility] = useState<ShopBranchEligibilitySummary>(() =>
    initialBranchesWorkspace?.eligibility ??
    evaluateBranchActivationEligibility(initialBranchesWorkspace?.branches ?? [])
  );
  const [canManageBranchesFlag, setCanManageBranchesFlag] = useState<boolean>(
    initialBranchesWorkspace?.canManageBranches ??
      (memberships[0]?.role === "owner")
  );
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchesError, setBranchesError] = useState<string | null>(initialBranchesError);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<ShopBranchDTO | null>(null);
  const [branchForm, setBranchForm] = useState<BranchFormState>(BLANK_BRANCH_FORM);
  const [branchFieldErrors, setBranchFieldErrors] = useState<Record<string, string>>({});
  const [branchModalError, setBranchModalError] = useState<string | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);
  const [togglingBranchId, setTogglingBranchId] = useState<string | null>(null);

  // Team & Access Control management state (Module 04D)
  const [teamWorkspace, setTeamWorkspace] = useState<TeamWorkspaceDTO | null>(initialTeamWorkspace);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(initialTeamError);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmailInput, setInviteEmailInput] = useState("");
  const [inviteRoleInput, setInviteRoleInput] = useState<"STAFF" | "MANAGER">("STAFF");
  const [inviteFormError, setInviteFormError] = useState<string | null>(null);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [lastInviteDeliveryNotice, setLastInviteDeliveryNotice] = useState<InviteDeliveryReport | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [busyInvitationId, setBusyInvitationId] = useState<string | null>(null);
  const [revokeConfirmMember, setRevokeConfirmMember] = useState<TeamMemberDTO | null>(null);
  const [revokeReasonInput, setRevokeReasonInput] = useState("");

  const activeMembership = useMemo(
    () => memberships.find((m) => m.shopId === activeShopId) ?? memberships[0],
    [memberships, activeShopId]
  );

  const isOwner = activeMembership?.role === "owner";
  const canEditProfile = Boolean(isOwner || shop?.canEditProfile);
  const canManageBranches = Boolean(isOwner || canManageBranchesFlag);
  const canCreateCatalogue = Boolean(isOwner || catalogueCapabilities?.canCreate);
  const canUpdateCatalogue = Boolean(isOwner || catalogueCapabilities?.canUpdate);
  const canArchiveCatalogue = Boolean(isOwner || catalogueCapabilities?.canArchive);
  const canImportCatalogue = Boolean(isOwner || catalogueCapabilities?.canImport);
  const canReadInventory = Boolean(isOwner || (catalogueCapabilities?.canReadInventory ?? true));
  const canUpdateInventory = Boolean(isOwner || catalogueCapabilities?.canUpdateInventory);
  const canManagePricing = Boolean(isOwner || catalogueCapabilities?.canManagePricing);

  const effectiveVerificationStatus =
    shop?.verificationStatus ?? activeMembership?.shop.verificationStatus ?? "not_submitted";
  const effectiveSellingStatus =
    shop?.sellingStatus ?? activeMembership?.shop.sellingStatus ?? "pending";

  const sellerAccessTier: "restricted" | "onboarding" | "pending_verification" | "active" =
    effectiveSellingStatus === "suspended" ||
    effectiveVerificationStatus === "suspended" ||
    effectiveVerificationStatus === "rejected"
      ? "restricted"
      : effectiveVerificationStatus === "not_submitted"
      ? "onboarding"
      : effectiveSellingStatus !== "active"
      ? "pending_verification"
      : "active";

  const allowedSections = useMemo<WorkspaceSection[]>(() => {
    if (sellerAccessTier === "restricted") return ["overview"];
    if (sellerAccessTier === "onboarding") return ["overview", "profile", "branches"];
    if (sellerAccessTier === "pending_verification") {
      return ["overview", "profile", "branches", "products", "bulk_import"];
    }
    return SECTIONS.map((s) => s.id);
  }, [sellerAccessTier]);

  const effectiveSection: WorkspaceSection = allowedSections.includes(section)
    ? section
    : "overview";

  const PRODUCTS_PAGE_SIZE = 25;

  const mediaProduct = useMemo(
    () => products.find((p) => p.id === mediaProductId) ?? null,
    [products, mediaProductId]
  );

  async function fetchShopProducts(
    shopId: string = activeShopId,
    overrides: Partial<{
      page: number;
      search: string;
      status: string;
      categoryId: string;
      availabilityStatus: string;
      stockFilter: "all" | "low_stock" | "out_of_stock" | "in_stock" | "non_tracked";
      sort: string;
    }> = {}
  ) {
    if (!shopId) return;
    const nextPage = overrides.page ?? productPage;
    const nextSearch = overrides.search !== undefined ? overrides.search : productQuery;
    const nextStatus = overrides.status ?? productStatusFilter;
    const nextCategory = overrides.categoryId ?? productCategoryFilter;
    const nextAvailability = overrides.availabilityStatus ?? productAvailabilityFilter;
    const nextStock = overrides.stockFilter ?? productStockFilter;
    const nextSort = overrides.sort ?? productSort;

    const [sortByRaw, sortOrderRaw] = nextSort.split(":");
    const sortBy = (
      ["updated_at", "created_at", "title", "gross_weight"].includes(sortByRaw)
        ? sortByRaw
        : "updated_at"
    ) as ListProductsOptions["sortBy"];
    const sortOrder = (sortOrderRaw === "asc" ? "asc" : "desc") as "asc" | "desc";

    setProductsLoading(true);
    const res = await listShopProductsAction(shopId, {
      page: nextPage,
      limit: PRODUCTS_PAGE_SIZE,
      status: nextStatus !== "all" ? nextStatus : undefined,
      categoryId: nextCategory !== "all" ? nextCategory : undefined,
      includeDescendantCategories: true,
      availabilityStatus: nextAvailability !== "all" ? nextAvailability : undefined,
      stockFilter: nextStock !== "all" ? nextStock : undefined,
      search: nextSearch.trim() || undefined,
      sortBy,
      sortOrder,
    });
    if (res.success) {
      setProducts(res.data.products);
      setProductsTotal(res.data.total);
      setProductsTotalPages(Math.max(1, res.data.totalPages));
      setProductPage(res.data.page);
      if (res.data.capabilities) {
        setCatalogueCapabilities(res.data.capabilities);
      }
      setProductsError(null);
      setSelectedProductIds([]);
    } else {
      setProductsError(res.error.message);
    }
    setProductsLoading(false);
  }

  async function refreshShopWorkspace(shopId: string) {
    if (!shopId) return;
    setWorkspaceLoading(true);
    setProductsLoading(true);
    setEnquiriesLoading(true);
    setBranchesLoading(true);
    setTeamLoading(true);

    const [shopRes, branchesRes, teamRes, prodRes, capRes, enqRes, quoteRes, rateRes, notifRes] = await Promise.all([
      getSellerShopWorkspaceAction(shopId),
      getShopBranchesWorkspaceAction(shopId),
      getShopTeamWorkspaceAction(shopId),
      listShopProductsAction(shopId, { page: 1, limit: PRODUCTS_PAGE_SIZE }),
      getShopCatalogueCapabilitiesAction(shopId),
      listShopEnquiriesWorkspaceAction(shopId, { bucket: "all", page: 1, limit: 15 }),
      listShopQuotationsAction(shopId),
      getPublicCurrentGoldRatesAction(),
      listMyNotificationsAction({ limit: 15 }),
    ]);

    if (shopRes.success) {
      setShop(shopRes.data);
      setShopError(null);
      setProfileForm(mapShopToProfileForm(shopRes.data));
      setHoursForm(normalizeOperatingHoursForForm(shopRes.data.operatingHours));
      setProfileFieldErrors({});
    } else {
      setShopError(shopRes.error.message);
      if (
        shopRes.error.code === "CROSS_TENANT_VIOLATION" ||
        shopRes.error.code === "UNAUTHORIZED" ||
        shopRes.error.code === "FORBIDDEN"
      ) {
        router.refresh();
      }
    }

    if (branchesRes.success) {
      setBranches(branchesRes.data.branches);
      setBranchEligibility(branchesRes.data.eligibility);
      setCanManageBranchesFlag(branchesRes.data.canManageBranches);
      setBranchesError(null);
    } else {
      setBranchesError(branchesRes.error.message);
    }

    if (teamRes.success) {
      setTeamWorkspace(teamRes.data);
      setTeamError(null);
    } else {
      setTeamError(teamRes.error.message);
    }

    if (prodRes.success) {
      setProducts(prodRes.data.products);
      setProductsTotal(prodRes.data.total);
      setProductsTotalPages(Math.max(1, prodRes.data.totalPages));
      setProductPage(prodRes.data.page);
      setCatalogueCapabilities(prodRes.data.capabilities ?? (capRes.success ? capRes.data : null));
      setProductsError(null);
    } else {
      setProductsError(prodRes.error.message);
      setCatalogueCapabilities(capRes.success ? capRes.data : null);
    }
    setSelectedProductIds([]);

    if (enqRes.success) {
      setEnquiries(enqRes.data.items);
      setEnquiriesTotalCount(enqRes.data.totalCount);
      setEnquiriesPage(enqRes.data.page);
      setEnquiriesTotalPages(enqRes.data.totalPages);
      setEnquiriesCounts(enqRes.data.counts);
      setAssignableMembers(enqRes.data.assignableMembers);
      setEnquiryCapabilities(enqRes.data.capabilities);
      setEnquiriesError(null);
    } else {
      setEnquiriesError(enqRes.error.message);
    }

    if (quoteRes.success) {
      setQuotations(quoteRes.data);
    }
    if (rateRes.success) {
      setGoldRates(rateRes.data);
    }
    if (notifRes.success) {
      setSellerNotifications(notifRes.data.items);
      setSellerUnreadCount(notifRes.data.unreadCount);
    }

    setWorkspaceLoading(false);
    setProductsLoading(false);
    setEnquiriesLoading(false);
    setBranchesLoading(false);
    setTeamLoading(false);
  }

  async function refreshTeamOnly(shopId: string = activeShopId) {
    if (!shopId) return;
    setTeamLoading(true);
    const res = await getShopTeamWorkspaceAction(shopId);
    if (res.success) {
      setTeamWorkspace(res.data);
      setTeamError(null);
    } else {
      setTeamError(res.error.message);
      if (
        res.error.code === "CROSS_TENANT_VIOLATION" ||
        res.error.code === "UNAUTHORIZED" ||
        res.error.code === "FORBIDDEN"
      ) {
        router.refresh();
      }
    }
    setTeamLoading(false);
  }

  async function refreshBranchesOnly(shopId: string = activeShopId) {
    if (!shopId) return;
    setBranchesLoading(true);
    const res = await getShopBranchesWorkspaceAction(shopId);
    if (res.success) {
      setBranches(res.data.branches);
      setBranchEligibility(res.data.eligibility);
      setCanManageBranchesFlag(res.data.canManageBranches);
      setBranchesError(null);
    } else {
      setBranchesError(res.error.message);
    }
    setBranchesLoading(false);
  }

  async function handleShopSwitch(nextShopId: string) {
    setActiveShopId(nextShopId);
    setMediaProductId(null);
    setInventoryProductId(null);
    setProductQuery("");
    setProductStatusFilter("all");
    setProductCategoryFilter("all");
    setProductAvailabilityFilter("all");
    setProductStockFilter("all");
    setProductSort("updated_at:desc");
    setProductPage(1);
    setSelectedProductIds([]);
    setCsvPreview(null);
    setEnquiryBucket("all");
    setEnquiryFilter("all");
    setEnquiryTypeFilter("all");
    setEnquiryAssigneeFilter("all");
    setEnquirySearch("");
    setEnquiriesPage(1);
    setActiveEnquiry(null);
    setQuoteEnquiry(null);
    setProfileBannerError(null);
    setProfileBannerSuccess(null);
    setProfileFieldErrors({});
    setCropModalState(null);
    setBranchModalOpen(false);
    setEditingBranch(null);
    setBranchFieldErrors({});
    setBranchModalError(null);
    setInviteModalOpen(false);
    setInviteFormError(null);
    setRevokeConfirmMember(null);
    setLastInviteDeliveryNotice(null);
    await refreshShopWorkspace(nextShopId);
  }

  async function refreshProductsOnly(shopId: string = activeShopId) {
    await fetchShopProducts(shopId);
  }

  async function refreshSellerNotifications() {
    setNotificationsLoading(true);
    const res = await listMyNotificationsAction({ limit: 15 });
    setNotificationsLoading(false);
    if (res.success) {
      setSellerNotifications(res.data.items);
      setSellerUnreadCount(res.data.unreadCount);
    }
  }

  async function handleMarkSellerNotificationRead(id: string) {
    const res = await markNotificationReadAction(id);
    if (res.success) {
      setSellerNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readAt: res.data.readAt } : n))
      );
      setSellerUnreadCount((prev) => Math.max(0, prev - 1));
    }
  }

  async function handleMarkAllSellerNotificationsRead() {
    const res = await markAllNotificationsReadAction();
    if (res.success) {
      const nowIso = new Date().toISOString();
      setSellerNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? nowIso })));
      setSellerUnreadCount(0);
      showToast("Marked all showroom notifications as read.", "info");
    }
  }

  async function refreshEnquiriesOnly(
    shopId: string = activeShopId,
    overrides?: Partial<{
      bucket: "all" | "unanswered" | "completed";
      status: string;
      enquiryType: string;
      assignedMembershipId: string;
      search: string;
      page: number;
    }>
  ): Promise<SerializedEnquiry[] | null> {
    if (!shopId) return null;
    const nextBucket = overrides?.bucket ?? enquiryBucket;
    const nextStatus = overrides?.status ?? enquiryFilter;
    const nextType = overrides?.enquiryType ?? enquiryTypeFilter;
    const nextAssignee = overrides?.assignedMembershipId ?? enquiryAssigneeFilter;
    const nextSearch = overrides?.search !== undefined ? overrides.search : enquirySearch;
    const nextPage = overrides?.page ?? enquiriesPage;

    setEnquiriesLoading(true);
    const [res, quotesRes] = await Promise.all([
      listShopEnquiriesWorkspaceAction(shopId, {
        bucket: nextBucket,
        status: nextStatus !== "all" ? nextStatus : undefined,
        enquiryType: nextType !== "all" ? nextType : undefined,
        assignedMembershipId: nextAssignee !== "all" ? nextAssignee : undefined,
        search: nextSearch.trim() || undefined,
        page: nextPage,
        limit: 15,
      }),
      listShopQuotationsAction(shopId),
    ]);
    setEnquiriesLoading(false);

    if (res.success) {
      setEnquiries(res.data.items);
      setEnquiriesTotalCount(res.data.totalCount);
      setEnquiriesPage(res.data.page);
      setEnquiriesTotalPages(res.data.totalPages);
      setEnquiriesCounts(res.data.counts);
      setAssignableMembers(res.data.assignableMembers);
      setEnquiryCapabilities(res.data.capabilities);
      setEnquiriesError(null);
      setActiveEnquiry((curr) =>
        curr ? res.data.items.find((row) => row.id === curr.id) ?? curr : null
      );
      setQuoteEnquiry((curr) =>
        curr ? res.data.items.find((row) => row.id === curr.id) ?? curr : null
      );
    } else {
      setEnquiriesError(res.error.message);
    }
    if (quotesRes.success) {
      setQuotations(quotesRes.data);
    }
    return res.success ? res.data.items : null;
  }

  const quotationsByEnquiry = useMemo(() => {
    const map = new Map<string, QuotationDTO[]>();
    for (const q of quotations) {
      const arr = map.get(q.enquiryId) ?? [];
      arr.push(q);
      map.set(q.enquiryId, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => b.versionNumber - a.versionNumber);
    }
    return map;
  }, [quotations]);

  // Pricing Engine Modal handlers
  async function openPricingModal(p: SerializedProduct) {
    if (!activeShopId) return;
    setPricingProduct(p);
    setPricingLoading(true);

    const existing = p.sellerPricing;
    setPricingForm({
      pricingMode: existing?.pricingMode ?? "dynamic_metal",
      metalType: existing?.metalType ?? ((getProductAttribute(p, "metalType")?.toLowerCase().includes("silver")
        ? "silver"
        : "gold") as ProductMetalType),
      purityCode: existing?.purityCode ?? (getProductAttribute(p, "purity")?.includes("18") ? "750" : "916"),
      metalFinishNote: existing?.metalFinishNote ?? "",
      netMetalWeight: existing?.netMetalWeight ?? (p.netWeight !== null ? String(p.netWeight) : ""),
      makingChargeType: existing?.makingChargeType ?? "percentage",
      makingChargeValue: existing?.makingChargeValue ?? "12",
      wastageType: existing?.wastageType ?? "none",
      wastageValue: existing?.wastageValue ?? "0",
      stoneValue: existing?.stoneValue ?? "0",
      otherCharges: existing?.otherCharges ?? "0",
      otherChargesLabel: existing?.otherChargesLabel ?? "",
      manualSellingPrice: existing?.manualSellingPrice ?? "",
      manualOverrideReason: existing?.manualOverrideReason ?? "",
      preferredRateType: existing?.preferredRateType ?? "PLATFORM_DEFAULT",
      localPremiumPerGram: existing?.localPremiumPerGram ?? "0",
      isPricingActive: existing?.isPricingActive ?? true,
    });

    const res = await getSellerProductPricingAction(activeShopId, p.id);
    setPricingLoading(false);
    if (res.success) {
      setPricingWorkspace(res.data);
      const prof = res.data.profile;
      if (prof) {
        setPricingForm({
          pricingMode: prof.pricingMode,
          metalType: prof.metalType,
          purityCode: prof.purityCode ?? "916",
          metalFinishNote: prof.metalFinishNote ?? "",
          netMetalWeight: prof.netMetalWeight ?? (p.netWeight !== null ? String(p.netWeight) : ""),
          makingChargeType: prof.makingChargeType,
          makingChargeValue: prof.makingChargeValue,
          wastageType: prof.wastageType,
          wastageValue: prof.wastageValue,
          stoneValue: prof.stoneValue,
          otherCharges: prof.otherCharges,
          otherChargesLabel: prof.otherChargesLabel ?? "",
          manualSellingPrice: prof.manualSellingPrice ?? "",
          manualOverrideReason: prof.manualOverrideReason ?? "",
          preferredRateType: prof.preferredRateType,
          localPremiumPerGram: prof.localPremiumPerGram,
          isPricingActive: prof.isPricingActive,
        });
      }
    } else {
      showToast(res.error.message || "Could not load pricing configuration.", "error");
    }
  }

  async function handleSavePricing(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !pricingProduct) return;
    setSavingPricing(true);
    const res = await upsertProductPricingProfileAction(activeShopId, pricingProduct.id, {
      pricingMode: pricingForm.pricingMode,
      metalType: pricingForm.metalType,
      purityCode: pricingForm.purityCode.trim() || null,
      metalFinishNote: pricingForm.metalFinishNote.trim() || null,
      netMetalWeight: pricingForm.netMetalWeight.trim() || null,
      makingChargeType: pricingForm.makingChargeType,
      makingChargeValue: pricingForm.makingChargeValue.trim() || "0",
      wastageType: pricingForm.wastageType,
      wastageValue: pricingForm.wastageValue.trim() || "0",
      stoneValue: pricingForm.stoneValue.trim() || "0",
      otherCharges: pricingForm.otherCharges.trim() || "0",
      otherChargesLabel: pricingForm.otherChargesLabel.trim() || null,
      manualSellingPrice:
        pricingForm.pricingMode === "manual_fixed" ? pricingForm.manualSellingPrice.trim() || null : null,
      manualOverrideReason:
        pricingForm.pricingMode === "manual_fixed" ? pricingForm.manualOverrideReason.trim() || null : null,
      preferredRateType: pricingForm.preferredRateType,
      localPremiumPerGram: pricingForm.localPremiumPerGram.trim() || "0",
      isPricingActive: pricingForm.isPricingActive,
    });
    setSavingPricing(false);

    if (!res.success) {
      showToast(res.error.message || "Could not save pricing profile.", "error");
      return;
    }

    showToast(`Saved pricing configuration & recalculated "${pricingProduct.title}".`, "success");
    const refreshed = await getSellerProductPricingAction(activeShopId, pricingProduct.id);
    if (refreshed.success) {
      setPricingWorkspace(refreshed.data);
    }
    await refreshProductsOnly();
  }

  async function handleRecalculatePrice() {
    if (!activeShopId || !pricingProduct) return;
    setRecalculatingPrice(true);
    const res = await recalculateShopProductPriceAction(activeShopId, pricingProduct.id);
    setRecalculatingPrice(false);
    if (!res.success) {
      showToast(res.error.message || "Recalculation failed.", "error");
      return;
    }
    showToast("Price snapshot recalculated against latest benchmark rates.", "success");
    const refreshed = await getSellerProductPricingAction(activeShopId, pricingProduct.id);
    if (refreshed.success) {
      setPricingWorkspace(refreshed.data);
    }
    await refreshProductsOnly();
  }

  // Immutable Quotation Desk handlers
  function openQuotationModal(enq: SerializedEnquiry, loadDraft?: QuotationDTO) {
    setQuoteEnquiry(enq);
    setQuoteError(null);

    const history = quotationsByEnquiry.get(enq.id) ?? [];
    const existingDraft = loadDraft ?? history.find((q) => q.status === "draft") ?? null;

    if (existingDraft) {
      setEditingDraftQuotationId(existingDraft.id);
      const inputs = existingDraft.inputsSnapshot ?? {};
      setQuoteForm({
        pricingMode:
          existingDraft.pricingMode === "manual_fixed" || existingDraft.pricingMode === "custom_quote"
            ? existingDraft.pricingMode
            : "dynamic_metal",
        metalType: ((inputs.metalType as string) || "gold") as ProductMetalType,
        purityCode: (inputs.purityCode as string) || "916",
        metalFinishNote: (inputs.metalFinishNote as string) || "",
        netMetalWeight: inputs.netMetalWeight != null ? String(inputs.netMetalWeight) : "",
        makingChargeType: ((inputs.makingChargeType as string) || "percentage") as MakingChargeType,
        makingChargeValue: inputs.makingChargeValue != null ? String(inputs.makingChargeValue) : "12",
        wastageType: ((inputs.wastageType as string) || "none") as WastageType,
        wastageValue: inputs.wastageValue != null ? String(inputs.wastageValue) : "0",
        stoneValue: inputs.stoneValue != null ? String(inputs.stoneValue) : "0",
        otherCharges: inputs.otherCharges != null ? String(inputs.otherCharges) : "0",
        otherChargesLabel: (inputs.otherChargesLabel as string) || "",
        localPremiumPerGram: inputs.localPremiumPerGram != null ? String(inputs.localPremiumPerGram) : "0",
        manualAdjustedTotal: existingDraft.isManualAdjustment || existingDraft.pricingMode === "manual_fixed" ? existingDraft.adjustedTotal : "",
        adjustmentReason: existingDraft.adjustmentReason || "",
        validityHours: existingDraft.validityHours || "24",
        sellerNotes: existingDraft.sellerNotes || "",
        proposedDesignDetails: existingDraft.proposedDesignDetails || "",
        allowStaleRateOverride: false,
      });
      return;
    }

    setEditingDraftQuotationId(null);
    const linkedProduct = enq.productId ? products.find((p) => p.id === enq.productId) : undefined;
    const sp = linkedProduct?.sellerPricing;
    if (sp) {
      setQuoteForm({
        pricingMode:
          sp.pricingMode === "manual_fixed"
            ? "manual_fixed"
            : sp.pricingMode === "quote_only"
            ? "custom_quote"
            : "dynamic_metal",
        metalType: sp.metalType,
        purityCode: sp.purityCode ?? "916",
        metalFinishNote: sp.metalFinishNote ?? "",
        netMetalWeight: sp.netMetalWeight ?? (linkedProduct?.netWeight ? String(linkedProduct.netWeight) : ""),
        makingChargeType: sp.makingChargeType,
        makingChargeValue: sp.makingChargeValue,
        wastageType: sp.wastageType,
        wastageValue: sp.wastageValue,
        stoneValue: sp.stoneValue,
        otherCharges: sp.otherCharges,
        otherChargesLabel: sp.otherChargesLabel ?? "",
        localPremiumPerGram: sp.localPremiumPerGram,
        manualAdjustedTotal: sp.pricingMode === "manual_fixed" ? sp.manualSellingPrice ?? "" : "",
        adjustmentReason: "",
        validityHours: "24",
        sellerNotes: "",
        proposedDesignDetails: "",
        allowStaleRateOverride: false,
      });
    } else {
      setQuoteForm({
        ...BLANK_QUOTATION_FORM,
        pricingMode: enq.enquiryType === "custom_design" ? "custom_quote" : "dynamic_metal",
        purityCode: enq.customRequest?.purityPreference || "916",
        netMetalWeight:
          enq.customRequest?.approxWeightGrams != null
            ? String(enq.customRequest.approxWeightGrams)
            : linkedProduct?.netWeight
            ? String(linkedProduct.netWeight)
            : "",
        proposedDesignDetails: enq.customRequest?.designDescription
          ? `Tailored proposal for ${enq.customRequest.referenceNumber}`
          : "",
      });
    }
  }

  function buildQuotationPayload(enq: SerializedEnquiry) {
    return {
      enquiryId: enq.id,
      pricingMode: quoteForm.pricingMode,
      metalType: quoteForm.metalType,
      purityCode: quoteForm.purityCode.trim() || null,
      metalFinishNote: quoteForm.metalFinishNote.trim() || null,
      netMetalWeight: quoteForm.netMetalWeight.trim() || null,
      makingChargeType: quoteForm.makingChargeType,
      makingChargeValue: quoteForm.makingChargeValue.trim() || "0",
      wastageType: quoteForm.wastageType,
      wastageValue: quoteForm.wastageValue.trim() || "0",
      stoneValue: quoteForm.stoneValue.trim() || "0",
      otherCharges: quoteForm.otherCharges.trim() || "0",
      otherChargesLabel: quoteForm.otherChargesLabel.trim() || null,
      localPremiumPerGram: quoteForm.localPremiumPerGram.trim() || "0",
      manualAdjustedTotal: quoteForm.manualAdjustedTotal.trim() || null,
      adjustmentReason: quoteForm.adjustmentReason.trim() || null,
      validityHours: Number(quoteForm.validityHours || "24"),
      sellerNotes: quoteForm.sellerNotes.trim() || null,
      proposedDesignDetails: quoteForm.proposedDesignDetails.trim() || null,
      allowStaleRateOverride: quoteForm.allowStaleRateOverride,
    };
  }

  async function handleSaveDraftQuotation() {
    if (!activeShopId || !quoteEnquiry) return;
    setQuoteError(null);
    setSavingDraftQuote(true);
    const res = await saveDraftQuotationAction(activeShopId, {
      ...buildQuotationPayload(quoteEnquiry),
      quotationId: editingDraftQuotationId,
    });
    setSavingDraftQuote(false);

    if (!res.success) {
      setQuoteError(res.error.message || "Could not save draft quotation.");
      showToast(res.error.message || "Draft quotation save failed.", "error");
      return;
    }

    setEditingDraftQuotationId(res.data.id);
    showToast(
      `Saved seller-only draft ${res.data.quotationNumber} v${res.data.versionNumber} (hidden from customer until issued).`,
      "success"
    );
    await refreshEnquiriesOnly();
  }

  async function handleIssueDraftQuotation(draftId: string) {
    if (!activeShopId) return;
    setQuoteError(null);
    setQuoteBusyId(draftId);
    const res = await issueDraftQuotationAction(activeShopId, draftId);
    setQuoteBusyId(null);
    if (!res.success) {
      setQuoteError(res.error.message || "Could not publish draft quotation.");
      showToast(res.error.message || "Draft issue failed.", "error");
      return;
    }
    if (editingDraftQuotationId === draftId) {
      setEditingDraftQuotationId(null);
    }
    showToast(
      `Issued immutable quotation ${res.data.quotationNumber} v${res.data.versionNumber}.`,
      "success"
    );
    await refreshEnquiriesOnly();
  }

  async function handleWithdrawQuotation(q: QuotationDTO) {
    if (!activeShopId) return;
    setQuoteError(null);
    setQuoteBusyId(q.id);
    const res = await withdrawQuotationAction(activeShopId, {
      quotationId: q.id,
      reason: "Withdrawn from Showroom Quotation Desk",
      expectedVersion: q.version,
    });
    setQuoteBusyId(null);
    if (!res.success) {
      setQuoteError(res.error.message || "Could not withdraw quotation.");
      showToast(res.error.message || "Withdrawal failed.", "error");
      return;
    }
    if (editingDraftQuotationId === q.id) {
      setEditingDraftQuotationId(null);
    }
    showToast(`Withdrew ${q.quotationNumber} v${q.versionNumber}.`, "info");
    await refreshEnquiriesOnly();
  }

  async function handleSubmitQuotation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !quoteEnquiry) return;
    setQuoteError(null);

    if (editingDraftQuotationId) {
      // Save latest edits to draft, then promote to immutable issued snapshot
      setIssuingQuote(true);
      const saved = await saveDraftQuotationAction(activeShopId, {
        ...buildQuotationPayload(quoteEnquiry),
        quotationId: editingDraftQuotationId,
      });
      if (!saved.success) {
        setIssuingQuote(false);
        setQuoteError(saved.error.message || "Could not issue draft quotation.");
        showToast(saved.error.message || "Quotation validation failed.", "error");
        return;
      }
      const issued = await issueDraftQuotationAction(activeShopId, saved.data.id);
      setIssuingQuote(false);
      if (!issued.success) {
        setQuoteError(issued.error.message || "Could not promote draft quotation.");
        showToast(issued.error.message || "Quotation validation failed.", "error");
        return;
      }
      setEditingDraftQuotationId(null);
      showToast(
        `Issued immutable quotation ${issued.data.quotationNumber} v${issued.data.versionNumber} (${formatInrAmount(
          issued.data.adjustedTotal,
          issued.data.currency
        )}).`,
        "success"
      );
      await refreshEnquiriesOnly();
      return;
    }

    const history = (quotationsByEnquiry.get(quoteEnquiry.id) ?? []).filter(
      (q) => q.status !== "draft"
    );
    const latestExisting = history[0] ?? null;

    const payload = buildQuotationPayload(quoteEnquiry);

    setIssuingQuote(true);
    const res = latestExisting
      ? await reviseQuotationAction(activeShopId, latestExisting.id, payload)
      : await issueQuotationAction(activeShopId, payload);
    setIssuingQuote(false);

    if (!res.success) {
      setQuoteError(res.error.message || "Could not issue quotation.");
      showToast(res.error.message || "Quotation validation failed.", "error");
      return;
    }

    showToast(
      `Issued immutable quotation ${res.data.quotationNumber} v${res.data.versionNumber} (${formatInrAmount(
        res.data.adjustedTotal,
        res.data.currency
      )}).`,
      "success"
    );
    await refreshEnquiriesOnly();
  }

  const filteredEnquiries = enquiries;

  const activeProductsCount = useMemo(() => products.filter((p) => p.status === "active").length, [products]);
  const draftProductsCount = useMemo(() => products.filter((p) => p.status === "draft").length, [products]);
  const pendingEnquiriesCount = enquiriesCounts.unanswered;

  // Product modal & lifecycle handlers
  function openCreateProductModal() {
    setEditingProduct(null);
    setProductModalOpen(true);
  }

  function openEditProductModal(p: SerializedProduct) {
    setEditingProduct(p);
    setProductModalOpen(true);
  }

  function toggleProductSelection(productId: string) {
    setSelectedProductIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  }

  function toggleSelectAllPageProducts() {
    const pageIds = products.map((p) => p.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedProductIds.includes(id));
    setSelectedProductIds(allSelected ? [] : pageIds);
  }

  async function handleLifecycleTransition(
    p: SerializedProduct,
    nextStatus: ProductStatus,
    reason?: string
  ) {
    if (!activeShopId) return;
    setBusyProductId(p.id);
    const res = await transitionProductLifecycleAction(activeShopId, p.id, {
      nextStatus,
      reason: reason ?? null,
    });
    setBusyProductId(null);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Moved "${p.title}" to ${formatProductStatusLabel(res.data.status)}.`, "success");
    await refreshProductsOnly();
  }

  async function handleRestoreProduct(p: SerializedProduct) {
    if (!activeShopId) return;
    setBusyProductId(p.id);
    const res = await restoreProductAction(activeShopId, p.id, "draft");
    setBusyProductId(null);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Restored "${p.title}" back to Draft.`, "success");
    await refreshProductsOnly();
  }

  async function handleArchiveProduct(p: SerializedProduct) {
    if (!activeShopId) return;
    setBusyProductId(p.id);
    const res = await archiveProductAction(activeShopId, p.id);
    setBusyProductId(null);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Archived "${p.title}". Historical quotations and stock ledger preserved.`, "info");
    await refreshProductsOnly();
  }

  async function handleDuplicateProduct(p: SerializedProduct) {
    if (!activeShopId) return;
    setBusyProductId(p.id);
    const res = await duplicateProductAction(activeShopId, p.id, { copyImages: true });
    setBusyProductId(null);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Duplicated "${p.title}" into new draft "${res.data.title}".`, "success");
    await fetchShopProducts(activeShopId, { page: 1 });
  }

  async function handleDeleteUnreferencedDraft(p: SerializedProduct) {
    if (!activeShopId) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Permanently delete unreferenced draft "${p.title}"? If it has historical enquiries, quotations, or stock movements, use Archive instead.`
      )
    ) {
      return;
    }
    setBusyProductId(p.id);
    const res = await deleteUnreferencedDraftAction(activeShopId, p.id);
    setBusyProductId(null);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast(`Permanently deleted draft "${p.title}".`, "info");
    await refreshProductsOnly();
  }

  async function handleApplyBulkLifecycle() {
    if (!activeShopId || selectedProductIds.length === 0) return;
    setRunningBulk(true);
    const res = await bulkProductLifecycleAction(activeShopId, {
      productIds: selectedProductIds,
      nextStatus: bulkNextStatus,
      reason: bulkReason.trim() || null,
    });
    setRunningBulk(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    const { succeededIds, failedItems } = res.data;
    if (failedItems.length > 0 && succeededIds.length > 0) {
      showToast(
        `Updated ${succeededIds.length} item(s); ${failedItems.length} skipped (${failedItems[0]?.message}).`,
        "info"
      );
    } else if (failedItems.length > 0) {
      showToast(failedItems[0]?.message || "No selected items could be transitioned.", "error");
    } else {
      showToast(
        `Updated ${succeededIds.length} listing(s) to ${formatProductStatusLabel(bulkNextStatus)}.`,
        "success"
      );
      setBulkReason("");
    }
    await refreshProductsOnly();
  }

  // Media gallery handlers
  function openMediaModal(productId: string) {
    setMediaProductId(productId);
    setImageAltText("");
    setImageIsPrimary(false);
    setExternalImageUrl("");
  }

  async function handleFileUploadImage(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !mediaProductId) return;
    const file = mediaFileInputRef.current?.files?.[0];
    if (!file) {
      showToast("Select a JPEG, PNG, or WebP photograph first.", "error");
      return;
    }

    const fd = new FormData();
    fd.set("file", file);
    if (imageAltText.trim()) fd.set("altText", imageAltText.trim());
    if (imageIsPrimary) fd.set("isPrimary", "true");

    setUploadingImage(true);
    const res = await uploadProductImageAction(activeShopId, mediaProductId, fd);
    setUploadingImage(false);

    if (!res.success) {
      showToast(res.error.message || "Upload failed.", "error");
      return;
    }

    showToast("Photo uploaded securely to private showroom media vault.", "success");
    setImageAltText("");
    setImageIsPrimary(false);
    if (mediaFileInputRef.current) mediaFileInputRef.current.value = "";
    await refreshProductsOnly();
  }

  async function handleAttachExternalUrl(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !mediaProductId) return;
    const url = externalImageUrl.trim();
    if (!url) {
      showToast("Enter an image URL or /api/media/ path.", "error");
      return;
    }

    setUploadingImage(true);
    const res = await attachProductImageAction(activeShopId, mediaProductId, {
      storagePath: url,
      altText: imageAltText.trim() || mediaProduct?.title || null,
      sortOrder: mediaProduct?.images?.length ?? 0,
      isPrimary: imageIsPrimary,
    });
    setUploadingImage(false);

    if (!res.success) {
      showToast(res.error.message || "Could not attach photo reference.", "error");
      return;
    }

    showToast("Image attached to product gallery.", "success");
    setExternalImageUrl("");
    setImageAltText("");
    setImageIsPrimary(false);
    await refreshProductsOnly();
  }

  async function handleSetPrimaryImage(imageId: string) {
    if (!activeShopId || !mediaProductId) return;
    const res = await setPrimaryProductImageAction(activeShopId, mediaProductId, imageId);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast("Primary display photo updated.", "success");
    await refreshProductsOnly();
  }

  async function handleMoveMediaImage(imageId: string, direction: "up" | "down") {
    if (!activeShopId || !mediaProductId || !mediaProduct?.images) return;
    const orderedIds = mediaProduct.images.map((img) => img.id);
    const currentIdx = orderedIds.indexOf(imageId);
    if (currentIdx < 0) return;
    const targetIdx = direction === "up" ? currentIdx - 1 : currentIdx + 1;
    if (targetIdx < 0 || targetIdx >= orderedIds.length) return;
    const nextOrder = [...orderedIds];
    const [moved] = nextOrder.splice(currentIdx, 1);
    nextOrder.splice(targetIdx, 0, moved);

    setUploadingImage(true);
    const res = await reorderProductImagesAction(activeShopId, mediaProductId, nextOrder);
    setUploadingImage(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast("Gallery order updated.", "success");
    await refreshProductsOnly();
  }

  async function handleRemoveImage(imageId: string) {
    if (!activeShopId || !mediaProductId) return;
    const res = await removeProductImageAction(activeShopId, mediaProductId, imageId);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast("Photo removed from gallery.", "info");
    await refreshProductsOnly();
  }

  async function handleUploadProductVideo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !mediaProductId) return;
    const file = videoFileInputRef.current?.files?.[0];
    if (!file) {
      showToast("Select an MP4, WebM, or MOV video file to upload.", "error");
      return;
    }
    const fd = new FormData();
    fd.set("file", file);
    if (videoTitleInput.trim()) fd.set("title", videoTitleInput.trim());

    setUploadingVideo(true);
    const res = await uploadProductVideoAction(activeShopId, mediaProductId, fd);
    setUploadingVideo(false);
    if (!res.success) {
      showToast(res.error.message || "Video upload failed.", "error");
      return;
    }
    showToast("Showcase video uploaded to private showroom vault.", "success");
    setVideoTitleInput("");
    if (videoFileInputRef.current) videoFileInputRef.current.value = "";
    await refreshProductsOnly();
  }

  async function handleAttachProductVideoUrl(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !mediaProductId || !videoUrlInput.trim()) return;
    setUploadingVideo(true);
    const res = await attachProductVideoUrlAction(activeShopId, mediaProductId, {
      url: videoUrlInput.trim(),
      title: videoTitleInput.trim() || undefined,
    });
    setUploadingVideo(false);
    if (!res.success) {
      showToast(res.error.message || "Could not attach showcase video.", "error");
      return;
    }
    showToast("Showcase video attached to listing.", "success");
    setVideoUrlInput("");
    setVideoTitleInput("");
    await refreshProductsOnly();
  }

  async function handleRemoveProductVideo(videoId: string) {
    if (!activeShopId || !mediaProductId) return;
    setUploadingVideo(true);
    const res = await removeProductVideoAction(activeShopId, mediaProductId, videoId);
    setUploadingVideo(false);
    if (!res.success) {
      showToast(res.error.message, "error");
      return;
    }
    showToast("Showcase video removed.", "info");
    await refreshProductsOnly();
  }

  // CSV / XLSX / ZIP Bulk Import helpers & handlers
  function extractZipImageNamesFromArrayBuffer(buffer: ArrayBuffer): string[] {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 22) return [];
    const minOff = Math.max(0, bytes.length - 65557);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return [];
    const total = view.getUint16(eocd + 10, true);
    let ptr = view.getUint32(eocd + 16, true);
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const names: string[] = [];
    for (let i = 0; i < total && ptr + 46 <= bytes.length; i++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const rawName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;
      const clean = rawName.replace(/\\/g, "/");
      if (clean.endsWith("/") || clean.startsWith("__MACOSX/")) continue;
      const base = clean.split("/").pop() || "";
      if (base.startsWith("._")) continue;
      if (/\.(jpg|jpeg|png|webp)$/i.test(base)) {
        names.push(base);
      }
    }
    return names;
  }

  function handleDownloadFailedRowsCsv() {
    if (!csvPreview || csvPreview.failedRows.length === 0) return;
    const failedCsv = buildFailedRowsCsv(csvPreview);
    if (!failedCsv) return;
    const blob = new Blob([failedCsv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${shop?.slug || "aurivon"}_failed_import_rows.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${csvPreview.failedRows.length} failed row(s) for correction.`, "info");
  }

  async function handleExportShopCatalogue() {
    if (!activeShopId) return;
    let exportList = products;
    if (productsTotal > products.length) {
      const fullRes = await listShopProductsAction(activeShopId, { page: 1, limit: 100 });
      if (fullRes.success) {
        exportList = fullRes.data.products;
      }
    }
    if (exportList.length === 0) {
      showToast("No products in showroom catalogue to export.", "info");
      return;
    }
    const readTypedOrLegacy = (p: SerializedProduct, code: string, legacyKey?: string): string => {
      const typed = p.typedAttributes?.find((t) => t.code === code);
      if (typed) return typed.displayValue;
      const val = getProductAttribute(p, legacyKey || code);
      return val ?? "";
    };
    exportRowsToCsv(
      `${shop?.slug || "showroom"}_catalogue_export.csv`,
      [
        "sku",
        "title",
        "categorySlug",
        "categoryPath",
        "metalType",
        "purity",
        "grossWeight",
        "netWeight",
        "price",
        "pricingMode",
        "purchaseMode",
        "fulfilmentOptions",
        "customisationAvailable",
        "status",
        "stockMode",
        "availabilityStatus",
        "metalColour",
        "finish",
        "hallmark",
        "huid",
        "stoneType",
        "stoneDetails",
        "settingType",
        "stoneCertification",
        "ringSize",
        "occasion",
        "designStyle",
        "genderTarget",
        "description",
      ],
      exportList.map((p) => [
        p.sku ?? "",
        p.title,
        p.category?.slug ?? "",
        p.taxonomy?.displayPath || p.category?.name || "",
        readTypedOrLegacy(p, "metal_type", "metalType"),
        readTypedOrLegacy(p, "purity", "purity"),
        p.grossWeight ?? "",
        p.netWeight ?? "",
        p.pricingSummary?.estimatedTotal ?? "",
        p.pricingSummary?.pricingMode ?? "",
        p.purchaseMode ?? "",
        p.fulfilmentOptions ?? "collect_only",
        p.customisationAvailable ? "Yes" : "No",
        p.status,
        p.stockMode ?? "standard",
        p.availabilityStatus,
        readTypedOrLegacy(p, "metal_colour", "metalColour"),
        readTypedOrLegacy(p, "finish", "finish"),
        readTypedOrLegacy(p, "hallmark", "hallmark"),
        readTypedOrLegacy(p, "huid", "huid"),
        readTypedOrLegacy(p, "stone_type", "stoneType"),
        getProductAttribute(p, "stoneDetails") ?? "",
        readTypedOrLegacy(p, "setting_type", "settingType"),
        readTypedOrLegacy(p, "stone_certification", "stoneCertification"),
        readTypedOrLegacy(p, "ring_size", "ringSize"),
        readTypedOrLegacy(p, "occasion", "occasion"),
        readTypedOrLegacy(p, "design_style", "designStyle"),
        readTypedOrLegacy(p, "gender_target", "genderTarget"),
        p.description ?? "",
      ])
    );
    showToast(`Exported ${exportList.length} catalogue items to CSV.`, "success");
  }

  function handleCsvFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    setCsvPreview(null);
    setLastImportSummary(null);

    if (file.name.toLowerCase().endsWith(".xlsx")) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const buf = ev.target?.result;
        if (buf instanceof ArrayBuffer) {
          const bytes = new Uint8Array(buf);
          let binary = "";
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          setXlsxBase64(btoa(binary));
          setCsvContent("");
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = typeof ev.target?.result === "string" ? ev.target.result : "";
      setXlsxBase64(null);
      setCsvContent(text);
    };
    reader.readAsText(file);
  }

  function handleBulkZipSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setBulkZipFile(file);
    if (!file) {
      setAvailableImageNames(bulkLooseImages.map((f) => f.name));
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const buf = ev.target?.result;
      if (buf instanceof ArrayBuffer) {
        const zipNames = extractZipImageNamesFromArrayBuffer(buf);
        const merged = Array.from(new Set([...zipNames, ...bulkLooseImages.map((f) => f.name)]));
        setAvailableImageNames(merged);
        showToast(`Scanned ZIP archive: found ${zipNames.length} image file(s).`, "info");
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function handleBulkLooseImagesSelected(e: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    setBulkLooseImages(selected);
    const looseNames = selected.map((f) => f.name);
    setAvailableImageNames(Array.from(new Set([...looseNames])));
  }

  async function handleValidateCsv() {
    if (!activeShopId || (!csvContent.trim() && !xlsxBase64)) {
      showToast("Upload a .csv / .xlsx file or paste CSV content first.", "error");
      return;
    }
    setValidatingCsv(true);
    const res = await validateBulkSpreadsheetImportAction(activeShopId, {
      csvContent: xlsxBase64 ? undefined : csvContent,
      xlsxBase64: xlsxBase64 ?? undefined,
      availableImageFilenames: availableImageNames,
      forceDraft: forceImportAsDraft,
    });
    setValidatingCsv(false);
    if (!res.success) {
      showToast(res.error.message || "Spreadsheet preview validation failed.", "error");
      return;
    }
    setCsvPreview(res.data);
    showToast(
      `Validated ${res.data.totalRows} rows: ${res.data.validCount} ready, ${res.data.errorCount} issues.`,
      res.data.errorCount > 0 ? "info" : "success"
    );
  }

  async function uploadSelectedBulkImages(targetProductIds?: string[]): Promise<BulkImageUploadSummary | null> {
    if (!activeShopId) return null;
    if (!bulkZipFile && bulkLooseImages.length === 0) return null;

    const fd = new FormData();
    fd.set("shopId", activeShopId);
    if (bulkZipFile) fd.set("zipFile", bulkZipFile);
    for (const img of bulkLooseImages) {
      fd.append("images", img);
    }
    if (targetProductIds && targetProductIds.length > 0) {
      fd.set("productIds", targetProductIds.join(","));
    }

    const resp = await fetch("/api/seller/bulk-import/images", {
      method: "POST",
      body: fd,
    });
    const json = (await resp.json()) as {
      success: boolean;
      data?: BulkImageUploadSummary;
      error?: string;
    };
    if (!resp.ok || !json.success || !json.data) {
      throw new Error(json.error || "Bulk photo upload failed.");
    }
    return json.data;
  }

  async function handleExecuteCsvImport() {
    if (!activeShopId || !csvPreview || csvPreview.stagedRecords.length === 0) return;
    setImportingCsv(true);
    setLastImportSummary(null);

    const records = csvPreview.stagedRecords;
    const BATCH_SIZE = 25;
    const totalBatches = Math.ceil(records.length / BATCH_SIZE);
    const allCreatedIds: string[] = [];

    try {
      for (let b = 0; b < totalBatches; b++) {
        const slice = records.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        setImportProgress({
          phase: "products",
          completed: allCreatedIds.length,
          total: records.length,
          label: `Importing batch ${b + 1} of ${totalBatches} (${allCreatedIds.length}/${records.length} products)...`,
        });

        const batchRes = await executeBulkCatalogueImportBatchAction(activeShopId, {
          records: slice,
          forceDraft: forceImportAsDraft,
          batchNumber: b + 1,
          totalBatches,
        });

        if (!batchRes.success) {
          showToast(
            `Batch ${b + 1}/${totalBatches} failed: ${batchRes.error.message}`,
            "error"
          );
          setImportingCsv(false);
          setImportProgress(null);
          return;
        }
        allCreatedIds.push(...batchRes.data.createdProductIds);
      }

      let imageSummary: BulkImageUploadSummary | null = null;
      if (bulkZipFile || bulkLooseImages.length > 0) {
        setImportProgress({
          phase: "images",
          completed: allCreatedIds.length,
          total: records.length,
          label: `Matching and uploading product photos for ${allCreatedIds.length} product(s)...`,
        });
        imageSummary = await uploadSelectedBulkImages(allCreatedIds);
      }

      setImportProgress({
        phase: "done",
        completed: allCreatedIds.length,
        total: records.length,
        label: `Completed: ${allCreatedIds.length} product(s) imported.`,
      });

      setLastImportSummary({
        importedCount: allCreatedIds.length,
        errorCount: csvPreview.errorCount,
        createdProductIds: allCreatedIds,
        imageSummary,
      });

      showToast(
        imageSummary
          ? `Imported ${allCreatedIds.length} products and linked ${imageSummary.uploadedCount} photos.`
          : `Imported ${allCreatedIds.length} products into showroom catalogue.`,
        "success"
      );

      setCsvContent("");
      setXlsxBase64(null);
      setCsvFileName("");
      setCsvPreview(null);
      setBulkZipFile(null);
      setBulkLooseImages([]);
      setAvailableImageNames([]);
      if (csvFileInputRef.current) csvFileInputRef.current.value = "";
      if (bulkZipInputRef.current) bulkZipInputRef.current.value = "";
      if (bulkImagesInputRef.current) bulkImagesInputRef.current.value = "";
      await refreshProductsOnly();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Bulk import failed.", "error");
    } finally {
      setImportingCsv(false);
    }
  }

  async function handleUploadImagesToExistingSkus() {
    if (!activeShopId || (!bulkZipFile && bulkLooseImages.length === 0)) {
      showToast("Select a .zip archive or product photos first.", "error");
      return;
    }
    setUploadingBulkImagesOnly(true);
    try {
      const summary = await uploadSelectedBulkImages();
      if (summary) {
        setLastImportSummary({
          importedCount: 0,
          errorCount: summary.skippedInvalidCount,
          createdProductIds: [],
          imageSummary: summary,
        });
        showToast(
          `Matched & uploaded ${summary.uploadedCount} photo(s) across ${summary.linkedProductsCount} showroom product(s).`,
          summary.uploadedCount > 0 ? "success" : "info"
        );
        setBulkZipFile(null);
        setBulkLooseImages([]);
        setAvailableImageNames([]);
        if (bulkZipInputRef.current) bulkZipInputRef.current.value = "";
        if (bulkImagesInputRef.current) bulkImagesInputRef.current.value = "";
        await refreshProductsOnly();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Photo matching failed.", "error");
    } finally {
      setUploadingBulkImagesOnly(false);
    }
  }

  async function handlePublishImportedDrafts(productIds: string[]) {
    if (!activeShopId || productIds.length === 0) return;
    setPublishingImportedDrafts(true);
    let publishedTotal = 0;
    let failedTotal = 0;
    let firstFailure = "";

    const CHUNK = 50;
    for (let i = 0; i < productIds.length; i += CHUNK) {
      const slice = productIds.slice(i, i + CHUNK);
      const res = await bulkProductLifecycleAction(activeShopId, {
        productIds: slice,
        nextStatus: "active",
        reason: "Bulk publish after seller confirmation of imported drafts",
      });
      if (res.success) {
        publishedTotal += res.data.succeededIds.length;
        failedTotal += res.data.failedItems.length;
        if (!firstFailure && res.data.failedItems[0]?.message) {
          firstFailure = res.data.failedItems[0].message;
        }
      } else {
        failedTotal += slice.length;
        if (!firstFailure) firstFailure = res.error.message;
      }
    }

    setPublishingImportedDrafts(false);
    if (failedTotal > 0) {
      showToast(
        `Published ${publishedTotal} product(s); ${failedTotal} require review or missing gate (${firstFailure}).`,
        "info"
      );
    } else {
      showToast(`Published ${publishedTotal} imported product(s) live.`, "success");
    }
    await refreshProductsOnly();
  }

  // Enquiry workspace handlers (status, OCC, internal notes, assignee, report)
  function openEnquiryModal(enq: SerializedEnquiry) {
    setActiveEnquiry(enq);
    setEnquiryNextStatus(
      (enq.status as EnquiryWorkflowStatus) || "in_review"
    );
    const existingReply =
      typeof enq.metadata?.sellerResponse === "string" ? enq.metadata.sellerResponse : "";
    setEnquiryResponseNote(existingReply);
    setEnquiryStatusReason("");
    setInternalNoteInput("");
    setReportOpen(false);
    setReportReasonCategory("spam");
    setReportDetails("");
  }

  async function handleSaveEnquiryUpdate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !activeEnquiry) return;
    setSavingEnquiry(true);
    const res = await updateEnquiryStatusAction(
      activeShopId,
      activeEnquiry.id,
      enquiryNextStatus,
      enquiryResponseNote.trim() || undefined,
      activeEnquiry.version,
      enquiryStatusReason.trim() || undefined
    );
    setSavingEnquiry(false);
    if (!res.success) {
      showToast(res.error.message || "Failed to update enquiry.", "error");
      return;
    }
    showToast("Enquiry status & showroom response saved.", "success");
    await refreshEnquiriesOnly();
  }

  async function handleAddInternalNote(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !activeEnquiry || !internalNoteInput.trim()) return;
    setSavingInternalNote(true);
    const res = await addEnquiryInternalNoteAction(activeShopId, {
      enquiryId: activeEnquiry.id,
      noteBody: internalNoteInput.trim(),
    });
    setSavingInternalNote(false);
    if (!res.success) {
      showToast(res.error.message || "Failed to add internal note.", "error");
      return;
    }
    setInternalNoteInput("");
    showToast("Added private showroom internal note.", "success");
    await refreshEnquiriesOnly();
  }

  async function handleAssignEnquiryMember(
    enquiry: SerializedEnquiry,
    assignedMembershipId: string
  ) {
    if (!activeShopId) return;
    setAssigningEnquiry(true);
    const res = await assignEnquiryMemberAction(activeShopId, {
      enquiryId: enquiry.id,
      assignedMembershipId: assignedMembershipId || null,
      expectedVersion: enquiry.version,
    });
    setAssigningEnquiry(false);
    if (!res.success) {
      showToast(res.error.message || "Could not assign team member.", "error");
      return;
    }
    showToast(
      res.data.assignedMemberName
        ? `Assigned ${enquiry.referenceNumber} to ${res.data.assignedMemberName}.`
        : `Unassigned ${enquiry.referenceNumber}.`,
      "success"
    );
    await refreshEnquiriesOnly();
  }

  async function handleSubmitEnquiryReport(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeEnquiry) return;
    setSubmittingReport(true);
    const res = await submitEngagementReportAction({
      enquiryId: activeEnquiry.id,
      reasonCategory: reportReasonCategory,
      details: reportDetails.trim(),
    });
    setSubmittingReport(false);
    if (!res.success) {
      showToast(res.error.message || "Could not submit governance report.", "error");
      return;
    }
    showToast("Submitted interaction report to AURIVON Platform Governance.", "success");
    setReportOpen(false);
    setReportDetails("");
  }

  // Storefront profile, operating hours & branding handlers
  function clearProfileFieldError(fieldKey: string) {
    setProfileFieldErrors((prev) => {
      if (!prev[fieldKey]) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });
  }

  function handleDayToggleOpen(dayIndex: number, nextOpen: boolean) {
    setHoursForm((prev) =>
      prev.map((entry, idx) =>
        idx === dayIndex
          ? {
              ...entry,
              isOpen: nextOpen,
              openTime: nextOpen ? entry.openTime || "10:30" : null,
              closeTime: nextOpen ? entry.closeTime || "20:30" : null,
            }
          : entry
      )
    );
    setProfileFieldErrors((prev) => {
      const next = { ...prev };
      delete next[`operatingHours.${dayIndex}.openTime`];
      delete next[`operatingHours.${dayIndex}.closeTime`];
      delete next[`operatingHours.${dayIndex}.dayOfWeek`];
      delete next.operatingHours;
      return next;
    });
  }

  function handleDayTimeChange(
    dayIndex: number,
    key: "openTime" | "closeTime",
    value: string
  ) {
    setHoursForm((prev) =>
      prev.map((entry, idx) =>
        idx === dayIndex ? { ...entry, [key]: value || null } : entry
      )
    );
    setProfileFieldErrors((prev) => {
      const next = { ...prev };
      delete next[`operatingHours.${dayIndex}.${key}`];
      delete next[`operatingHours.${dayIndex}.closeTime`];
      return next;
    });
  }

  function handleCopyMondayToWeekdays() {
    const mon = hoursForm[0];
    if (!mon) return;
    setHoursForm((prev) =>
      prev.map((entry, idx) =>
        idx >= 1 && idx <= 5
          ? {
              ...entry,
              isOpen: mon.isOpen,
              openTime: mon.isOpen ? mon.openTime || "10:30" : null,
              closeTime: mon.isOpen ? mon.closeTime || "20:30" : null,
            }
          : entry
      )
    );
    setProfileFieldErrors((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((k) => {
        if (k.startsWith("operatingHours")) delete next[k];
      });
      return next;
    });
    showToast("Applied Monday schedule to Tuesday through Saturday.", "info");
  }

  function handleCancelProfile() {
    setProfileForm(mapShopToProfileForm(shop));
    setHoursForm(normalizeOperatingHoursForForm(shop?.operatingHours));
    setProfileFieldErrors({});
    setProfileBannerError(null);
    setProfileBannerSuccess(null);
    showToast("Reverted unsaved showroom profile changes.", "info");
  }

  async function handleSelectBrandingFile(
    kind: ShopBrandingMediaKind,
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !canEditProfile) return;

    setProfileBannerError(null);
    setProfileBannerSuccess(null);

    if (file.size <= 0) {
      const msg = "Selected branding image file cannot be empty.";
      setProfileBannerError(msg);
      showToast(msg, "error");
      return;
    }

    if (file.size >= MAX_BRAND_MEDIA_BYTES) {
      const msg = "Branding image size must be strictly below 5 MB (JPEG, PNG, or WebP).";
      setProfileBannerError(msg);
      showToast(msg, "error");
      return;
    }

    try {
      const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      const detectedMime = detectBrandImageMagicMimeType(headerBytes);
      if (!detectedMime) {
        const msg =
          "Unsupported image format. Select an authentic JPEG, PNG, or WebP file (SVG/HTML/PDF blocked).";
        setProfileBannerError(msg);
        showToast(msg, "error");
        return;
      }

      const declared = normalizeDeclaredBrandImageMimeType(file.type);
      if (declared && declared !== "application/octet-stream" && declared !== detectedMime) {
        const msg = `File signature (${detectedMime}) does not match declared file type (${declared}).`;
        setProfileBannerError(msg);
        showToast(msg, "error");
        return;
      }

      setCropModalState({ kind, file });
    } catch {
      const msg = "Could not inspect the selected image file.";
      setProfileBannerError(msg);
      showToast(msg, "error");
    }
  }

  async function handleConfirmCroppedUpload(croppedFile: File) {
    if (!activeShopId || !cropModalState) return;
    const { kind } = cropModalState;
    setUploadingMediaKind(kind);
    setProfileBannerError(null);
    setProfileBannerSuccess(null);

    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", croppedFile);

    const res = await uploadShopBrandingImageAction(activeShopId, fd);
    setUploadingMediaKind(null);

    if (!res.success) {
      const msg = res.error.message || `Failed to upload showroom ${kind}.`;
      setProfileBannerError(msg);
      showToast(msg, "error");
      return;
    }

    setCropModalState(null);
    setShop((prev) => ({
      ...(prev ?? {}),
      ...res.data.shop,
      statusHistory: prev?.statusHistory,
      productCount: prev?.productCount,
    }));
    const okMsg =
      kind === "logo"
        ? "Showroom logo cropped and uploaded to public-jewellery-media."
        : "Showroom hero banner cropped and uploaded to public-jewellery-media.";
    setProfileBannerSuccess(okMsg);
    showToast(okMsg, "success");
  }

  async function handleRemoveBrandingMedia(kind: ShopBrandingMediaKind) {
    if (!activeShopId || !canEditProfile) return;
    setUploadingMediaKind(kind);
    setProfileBannerError(null);
    setProfileBannerSuccess(null);

    const res = await removeShopBrandingImageAction(activeShopId, kind);
    setUploadingMediaKind(null);

    if (!res.success) {
      const msg = res.error.message || `Could not remove showroom ${kind}.`;
      setProfileBannerError(msg);
      showToast(msg, "error");
      return;
    }

    setShop((prev) => ({
      ...(prev ?? {}),
      ...res.data.shop,
      statusHistory: prev?.statusHistory,
      productCount: prev?.productCount,
    }));
    const okMsg =
      kind === "logo"
        ? "Showroom logo removed (fallback monogram active)."
        : "Showroom hero banner removed.";
    setProfileBannerSuccess(okMsg);
    showToast(okMsg, "info");
  }

  async function handleSaveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !canEditProfile) return;

    setProfileFieldErrors({});
    setProfileBannerError(null);
    setProfileBannerSuccess(null);

    const payload = {
      ...profileForm,
      operatingHours: hoursForm.map((h) => ({
        dayOfWeek: h.dayOfWeek,
        isOpen: h.isOpen,
        openTime: h.isOpen ? h.openTime : null,
        closeTime: h.isOpen ? h.closeTime : null,
      })),
    };

    const clientCheck = shopProfileUpdateSchema.safeParse(payload);
    if (!clientCheck.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of clientCheck.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "profile";
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setProfileFieldErrors(nextErrors);
      const summaryMsg = "Please correct the highlighted showroom profile or operating hours fields.";
      setProfileBannerError(summaryMsg);
      showToast(summaryMsg, "error");
      return;
    }

    setSavingProfile(true);
    const res = await updateShopProfileAction(activeShopId, payload);
    setSavingProfile(false);

    if (!res.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of res.error.details ?? []) {
        if (issue.field && !nextErrors[issue.field]) {
          nextErrors[issue.field] = issue.message;
        }
      }
      setProfileFieldErrors(nextErrors);
      setProfileBannerError(res.error.message || "Could not update showroom profile.");
      showToast(res.error.message || "Could not update showroom profile.", "error");
      return;
    }

    setShop((prev) => ({
      ...(prev ?? {}),
      ...res.data,
      statusHistory: prev?.statusHistory,
      productCount: prev?.productCount,
    }));
    setProfileForm(mapShopToProfileForm(res.data));
    setHoursForm(normalizeOperatingHoursForForm(res.data.operatingHours));
    setProfileFieldErrors({});
    const savedMsg = "Showroom profile, customer service channels, and weekly operating hours saved.";
    setProfileBannerSuccess(savedMsg);
    showToast(savedMsg, "success");
  }

  // Physical Branch & Collection Counter handlers
  function clearBranchFieldError(fieldKey: string) {
    setBranchFieldErrors((prev) => {
      if (!prev[fieldKey]) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });
  }

  function openCreateBranchModal() {
    setEditingBranch(null);
    setBranchForm({
      ...BLANK_BRANCH_FORM,
      locality: shop?.locality ?? "",
      contactPhone: shop?.contactPhone ?? "",
      isPrimary: branchEligibility.activeBranchCount === 0,
    });
    setBranchFieldErrors({});
    setBranchModalError(null);
    setBranchModalOpen(true);
  }

  function openEditBranchModal(branch: ShopBranchDTO) {
    setEditingBranch(branch);
    setBranchForm(mapBranchToForm(branch));
    setBranchFieldErrors({});
    setBranchModalError(null);
    setBranchModalOpen(true);
  }

  async function handleSaveBranch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !canManageBranches) return;

    setBranchFieldErrors({});
    setBranchModalError(null);

    const payload = {
      name: branchForm.name,
      address: branchForm.address,
      locality: branchForm.locality,
      city: branchForm.city,
      state: branchForm.state,
      pincode: branchForm.pincode,
      latitude: branchForm.latitude.trim() === "" ? null : branchForm.latitude.trim(),
      longitude: branchForm.longitude.trim() === "" ? null : branchForm.longitude.trim(),
      contactPhone: branchForm.contactPhone,
      collectionInstructions:
        branchForm.collectionInstructions.trim() === ""
          ? null
          : branchForm.collectionInstructions.trim(),
      isPrimary: branchForm.isPrimary,
    };

    const schema = editingBranch ? branchUpdateSchema : branchCreateSchema;
    const clientCheck = schema.safeParse(payload);
    if (!clientCheck.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of clientCheck.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "branch";
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setBranchFieldErrors(nextErrors);
      const summaryMsg = "Please correct the highlighted branch address or coordinate fields.";
      setBranchModalError(summaryMsg);
      showToast(summaryMsg, "error");
      return;
    }

    setSavingBranch(true);
    const res = editingBranch
      ? await updateShopBranchAction(activeShopId, editingBranch.id, payload)
      : await createShopBranchAction(activeShopId, payload);
    setSavingBranch(false);

    if (!res.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of res.error.details ?? []) {
        if (issue.field && !nextErrors[issue.field]) {
          nextErrors[issue.field] = issue.message;
        }
      }
      setBranchFieldErrors(nextErrors);
      setBranchModalError(res.error.message || "Could not save branch.");
      showToast(res.error.message || "Could not save branch.", "error");
      return;
    }

    showToast(
      editingBranch
        ? `Updated branch "${res.data.branch.name}".`
        : `Created active showroom branch "${res.data.branch.name}".`,
      "success"
    );
    setBranchModalOpen(false);
    setEditingBranch(null);
    await refreshBranchesOnly(activeShopId);
  }

  async function handleToggleBranchStatus(branch: ShopBranchDTO) {
    if (!activeShopId || !canManageBranches) return;
    const nextActive = branch.status !== "active";
    setTogglingBranchId(branch.id);
    const res = await setShopBranchStatusAction(activeShopId, branch.id, {
      isActive: nextActive,
    });
    setTogglingBranchId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not update branch status.", "error");
      return;
    }

    showToast(
      nextActive
        ? `Reactivated branch "${res.data.branch.name}".`
        : `Deactivated branch "${res.data.branch.name}". Historical references remain preserved.`,
      nextActive ? "success" : "info"
    );
    await refreshBranchesOnly(activeShopId);
  }

  async function handleSetPrimaryBranch(branch: ShopBranchDTO) {
    if (!activeShopId || !canManageBranches) return;
    setTogglingBranchId(branch.id);
    const res = await setPrimaryShopBranchAction(activeShopId, branch.id);
    setTogglingBranchId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not designate primary branch.", "error");
      return;
    }

    showToast(`Set "${res.data.branch.name}" as Primary Showroom Branch.`, "success");
    await refreshBranchesOnly(activeShopId);
  }

  // Team & Access Control handlers (Module 04D)
  function openInviteTeamModal() {
    setInviteEmailInput("");
    setInviteRoleInput("STAFF");
    setInviteFormError(null);
    setInviteModalOpen(true);
  }

  async function handleCreateTeamInvitation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !isOwner) return;

    setInviteFormError(null);
    const check = createTeamInvitationSchema.safeParse({
      email: inviteEmailInput,
      role: inviteRoleInput,
    });
    if (!check.success) {
      setInviteFormError(check.error.issues[0]?.message || "Please enter a valid email and role.");
      return;
    }

    setSendingInvite(true);
    const res = await createTeamInvitationAction(activeShopId, {
      email: inviteEmailInput,
      role: inviteRoleInput,
    });
    setSendingInvite(false);

    if (!res.success) {
      setInviteFormError(res.error.message || "Could not create team invitation.");
      showToast(res.error.message || "Invitation creation failed.", "error");
      return;
    }

    setLastInviteDeliveryNotice(res.data.delivery);
    showToast(
      res.data.delivery.status === "sent"
        ? `Invitation sent to ${res.data.invitation.invitedEmail}.`
        : `Invitation created in PENDING state for ${res.data.invitation.invitedEmail}. ${res.data.delivery.message}`,
      res.data.delivery.status === "sent" ? "success" : "info"
    );
    setInviteModalOpen(false);
    await refreshTeamOnly(activeShopId);
  }

  async function handleResendTeamInvitation(inv: TeamInvitationDTO) {
    if (!activeShopId || !isOwner) return;
    setBusyInvitationId(inv.id);
    const res = await resendTeamInvitationAction(activeShopId, inv.id);
    setBusyInvitationId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not resend invitation.", "error");
      return;
    }

    setLastInviteDeliveryNotice(res.data.delivery);
    showToast(
      `Rotated invitation token & refreshed expiry for ${inv.invitedEmail}. ${res.data.delivery.message}`,
      res.data.delivery.status === "sent" ? "success" : "info"
    );
    await refreshTeamOnly(activeShopId);
  }

  async function handleCancelTeamInvitation(inv: TeamInvitationDTO) {
    if (!activeShopId || !isOwner) return;
    setBusyInvitationId(inv.id);
    const res = await cancelTeamInvitationAction(activeShopId, inv.id);
    setBusyInvitationId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not cancel invitation.", "error");
      return;
    }

    showToast(`Revoked pending invitation for ${inv.invitedEmail}.`, "info");
    await refreshTeamOnly(activeShopId);
  }

  async function handleChangeTeamMemberRole(member: TeamMemberDTO, nextRole: "MANAGER" | "STAFF") {
    if (!activeShopId || !isOwner || member.standardRole === nextRole) return;
    setBusyMemberId(member.membershipId);
    const res = await changeTeamMemberRoleAction(activeShopId, member.membershipId, {
      role: nextRole,
    });
    setBusyMemberId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not update member role.", "error");
      return;
    }

    showToast(`Updated ${member.displayName}'s showroom role to ${nextRole}.`, "success");
    await refreshTeamOnly(activeShopId);
  }

  async function handleConfirmRevokeMember(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId || !isOwner || !revokeConfirmMember) return;
    setBusyMemberId(revokeConfirmMember.membershipId);
    const res = await revokeTeamMembershipAction(activeShopId, revokeConfirmMember.membershipId, {
      reason: revokeReasonInput.trim() || undefined,
    });
    setBusyMemberId(null);

    if (!res.success) {
      showToast(res.error.message || "Could not revoke showroom access.", "error");
      return;
    }

    showToast(`Immediately revoked ${revokeConfirmMember.displayName}'s access to this showroom.`, "info");
    setRevokeConfirmMember(null);
    setRevokeReasonInput("");
    await refreshTeamOnly(activeShopId);
  }

  async function handleSignOut() {
    setSigningOut(true);
    const res = await signOutAction();
    emitSessionUpdated();
    if (res.success) {
      showToast("Signed out of Jeweller Portal.", "info");
      router.push("/seller/login");
      router.refresh();
    } else {
      showToast(res.error.message, "error");
      setSigningOut(false);
    }
  }

  return (
    <main className="dashboard-shell portal-shell--seller" id="main-content">
      {sidebarOpen && (
        <div
          className="dashboard-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      {/* Sidebar */}
      <aside className={`dashboard-sidebar ${sidebarOpen ? "is-open" : ""}`} aria-label="Jeweller portal navigation">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingRight: 8 }}>
          <div className="sidebar-label" style={{ marginBottom: 0 }}>AURIVON Merchant Desk</div>
          <ThemeToggle compact />
        </div>
        <div style={{ height: 10 }} />

        {/* Authorized Shop Card + Switcher */}
        <div style={{ padding: "0 8px 14px" }}>
          <div
            style={{
              background: "rgba(255, 255, 255, 0.05)",
              border: "1px solid rgba(212, 170, 98, 0.28)",
              borderRadius: "var(--radius)",
              padding: "10px 12px",
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase", color: "#e5c687", letterSpacing: "0.06em", marginBottom: 4 }}>
              Authorized Showroom ({activeMembership?.role || "member"})
            </div>
            {memberships.length > 1 ? (
              <select
                aria-label="Switch showroom"
                className="select"
                value={activeShopId}
                onChange={(e) => void handleShopSwitch(e.target.value)}
                style={{ width: "100%", marginBottom: 6 }}
              >
                {memberships.map((m) => (
                  <option key={m.shopId} value={m.shopId}>
                    {m.shop.displayName} ({m.role})
                  </option>
                ))}
              </select>
            ) : (
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff8ec", display: "flex", alignItems: "center", gap: 6 }}>
                <Store size={14} color="#d4aa62" /> {shop?.displayName || activeMembership?.shop.displayName || "Showroom"}
              </div>
            )}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
              <ShopVerificationBadge
                verificationStatus={shop?.verificationStatus ?? activeMembership?.shop.verificationStatus ?? "submitted"}
              />
            </div>
          </div>
        </div>

        {/* Grouped Business Navigation */}
        {SECTION_GROUPS.map((group) => {
          const visibleItems = SECTIONS.filter(
            (s) => s.group === group.id && allowedSections.includes(s.id)
          );
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.id}>
              <div className="sidebar-label" style={{ marginTop: group.id === "operations" ? 6 : 16 }}>
                {group.label}
              </div>
              {visibleItems.map((s) => {
                const Icon = s.icon;
                const badge =
                  s.id === "enquiries"
                    ? pendingEnquiriesCount
                    : s.id === "products"
                    ? productsTotal
                    : s.id === "branches"
                    ? branchEligibility.activeBranchCount
                    : s.id === "team"
                    ? (teamWorkspace?.members.length ?? 0) + (teamWorkspace?.owner ? 1 : 0)
                    : 0;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`sidebar-link ${effectiveSection === s.id ? "is-active" : ""}`}
                    onClick={() => {
                      setSection(s.id);
                      setSidebarOpen(false);
                    }}
                  >
                    <Icon size={16} />
                    <span style={{ flex: 1, textAlign: "left" }}>{s.label}</span>
                    {badge > 0 && <span className="nav-count">{badge}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}

        <div className="sidebar-label" style={{ marginTop: 18 }}>
          Showroom &amp; Workspaces
        </div>
        {isOwner && (
          <Link
            className="sidebar-link"
            href={activeShopId ? `/seller/onboarding?shopId=${activeShopId}` : "/seller/onboarding"}
          >
            <ShieldCheck size={16} /> Onboarding &amp; KYC
          </Link>
        )}
        {shop && shop.sellingStatus === "active" && (
          <Link className="sidebar-link" href={`/shops/${shop.slug}`}>
            <Eye size={16} /> Public Showroom Page
          </Link>
        )}
        {availablePortals.includes("admin") && (
          <Link className="sidebar-link" href="/admin/dashboard">
            <ShieldCheck size={16} /> Switch to Admin Console
          </Link>
        )}
        <Link className="sidebar-link" href="/customer/account">
          <UserCheck size={16} /> Customer Portal
        </Link>
        <Link className="sidebar-link" href="/">
          <Gem size={16} /> Marketplace Home
        </Link>
        <button
          type="button"
          className="sidebar-link"
          disabled={signingOut}
          onClick={handleSignOut}
          style={{ color: "#fda4af" }}
        >
          <LogOut size={16} /> {signingOut ? "Signing out..." : "Sign Out"}
        </button>
      </aside>

      {/* Main Content */}
      <section className="dashboard-main">
        {/* Top Bar */}
        <div className="dashboard-topbar">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <button
              type="button"
              className="icon-button mobile-menu-button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label="Toggle seller navigation"
            >
              <Menu size={17} />
            </button>
            <div>
              <nav className="portal-breadcrumbs" aria-label="Breadcrumb">
                <Link href="/seller/dashboard">Jeweller Portal</Link>
                <ChevronRight size={12} aria-hidden="true" />
                <span>{shop?.displayName || activeMembership?.shop.displayName || "Showroom"}</span>
                <ChevronRight size={12} aria-hidden="true" />
                <strong>{SECTIONS.find((s) => s.id === effectiveSection)?.label}</strong>
              </nav>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0 }}>
                  {sellerAccessTier === "restricted"
                    ? "Showroom Access Restricted"
                    : sellerAccessTier === "onboarding"
                    ? "Showroom Onboarding Activation"
                    : SECTIONS.find((s) => s.id === effectiveSection)?.label}
                </h1>
                <span className="portal-badge-chip">Jeweller Workspace</span>
              </div>
              <p>Business workspace for {user.displayName} ({activeMembership?.role || "member"}): manage inventory, Direct Buy &amp; showroom orders, quotations, staff, and analytics.</p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <WorkspaceSwitcher
              currentPortal="seller"
              availablePortals={availablePortals}
              compact
            />
            <button
              type="button"
              className="button button--light button--sm"
              onClick={() => {
                const next = !notificationsOpen;
                setNotificationsOpen(next);
                if (next) void refreshSellerNotifications();
              }}
              aria-expanded={notificationsOpen}
            >
              <Bell size={13} /> Notifications{sellerUnreadCount > 0 ? ` (${sellerUnreadCount})` : ""}
            </button>
            <button
              type="button"
              className="button button--light button--sm"
              onClick={() => void refreshShopWorkspace(activeShopId)}
              disabled={workspaceLoading}
            >
              <RefreshCw size={13} /> Refresh
            </button>
            {canCreateCatalogue && (sellerAccessTier === "active" || sellerAccessTier === "pending_verification") && (
              <button type="button" className="button button--gold button--sm" onClick={openCreateProductModal}>
                <Plus size={14} /> Add Jewellery Item
              </button>
            )}
          </div>
        </div>

        {notificationsOpen && (
          <div className="panel" style={{ marginBottom: 18 }}>
            <div className="panel-head">
              <div>
                <h2 style={{ margin: 0 }}>Showroom Engagement Notifications ({sellerUnreadCount} unread)</h2>
                <p style={{ margin: "2px 0 0" }}>
                  Privacy-safe alerts for new enquiries, custom requests, and quotation updates.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--light button--sm"
                  disabled={notificationsLoading}
                  onClick={() => void refreshSellerNotifications()}
                >
                  <RefreshCw size={12} /> Refresh
                </button>
                {sellerUnreadCount > 0 && (
                  <button
                    type="button"
                    className="button button--gold button--sm"
                    onClick={() => void handleMarkAllSellerNotificationsRead()}
                  >
                    <Check size={12} /> Mark All Read
                  </button>
                )}
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => setNotificationsOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
            <div className="panel-body">
              {notificationsLoading ? (
                <LoadingState message="Loading notifications..." />
              ) : sellerNotifications.length === 0 ? (
                <div className="inline-note">No showroom engagement notifications yet.</div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {sellerNotifications.map((n) => (
                    <div
                      key={n.id}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "var(--radius)",
                        border: n.readAt ? "1px solid var(--line)" : "1px solid var(--gold)",
                        background: n.readAt ? "var(--paper)" : "#fbf3df",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <strong style={{ display: "block", fontSize: 13 }}>{n.title}</strong>
                        <span style={{ fontSize: 12, color: "var(--muted)", display: "block" }}>
                          {n.safePreview}
                        </span>
                        <span style={{ fontSize: 11, color: "var(--muted)" }}>
                          {niceDate(n.createdAt)} · {n.eventType}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <button
                          type="button"
                          className="button button--light button--sm"
                          onClick={() => {
                            setSection("enquiries");
                            setNotificationsOpen(false);
                            if (!n.readAt) void handleMarkSellerNotificationRead(n.id);
                          }}
                        >
                          Open Inbox
                        </button>
                        {!n.readAt && (
                          <button
                            type="button"
                            className="button button--quiet button--sm"
                            onClick={() => void handleMarkSellerNotificationRead(n.id)}
                          >
                            Mark Read
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Role Notice for Staff */}
        {!isOwner && (
          <div className="inline-note" style={{ marginBottom: 18 }}>
            {(() => {
              const grantedPerms = [
                canCreateCatalogue ? "catalogue.create" : null,
                canUpdateCatalogue ? "catalogue.update" : null,
                canArchiveCatalogue ? "catalogue.archive" : null,
                canImportCatalogue ? "catalogue.import" : null,
                canUpdateInventory ? "inventory.update" : null,
                canManagePricing ? "pricing.manage" : null,
                enquiryCapabilities.canManageEnquiries ? "enquiries.manage" : null,
                enquiryCapabilities.canAssignEnquiries ? "enquiries.assign" : null,
                enquiryCapabilities.canManageQuotations ? "quotations.manage" : null,
                canEditProfile ? "shop.profile.edit" : null,
                canManageBranches ? "branch.manage" : null,
              ].filter((perm): perm is string => Boolean(perm));

              return grantedPerms.length > 0 ? (
                <>
                  <strong>Delegated Showroom Access:</strong> You are signed in with showroom role{" "}
                  <code>{activeMembership?.role || "staff"}</code> and granted{" "}
                  {grantedPerms.map((perm, idx) => (
                    <span key={perm}>
                      {idx > 0 ? ", " : ""}
                      <code>{perm}</code>
                    </span>
                  ))}
                  . Authorized tabs and actions are enabled; restricted actions remain locked unless separately granted.
                </>
              ) : (
                <>
                  <strong>Staff Read Access:</strong> You are signed in with showroom role{" "}
                  <code>{activeMembership?.role || "staff"}</code>. Without explicit permission grants (such as{" "}
                  <code>catalogue.create</code>, <code>catalogue.update</code>, <code>inventory.update</code>,{" "}
                  <code>shop.profile.edit</code>, or <code>branch.manage</code>), only showroom owners can create or
                  update catalogue items, adjust inventory, manage branches, respond to enquiries, or edit profile details.
                </>
              );
            })()}
          </div>
        )}

        {/* Verification Status Banner */}
        {shop && shop.sellingStatus !== "active" ? (
          <div
            style={{
              background: shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended" ? "var(--red-soft)" : "#fbf3df",
              border: `1px solid ${shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended" ? "var(--red)" : "var(--gold)"}`,
              borderRadius: "var(--radius)",
              padding: "14px 16px",
              marginBottom: 20,
              display: "flex",
              alignItems: "flex-start",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            {shop.verificationStatus === "rejected" || shop.verificationStatus === "suspended" ? (
              <AlertTriangle size={18} color="var(--red)" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <Clock size={18} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <div style={{ flex: 1, minWidth: 240, fontSize: 12.5 }}>
              <strong style={{ display: "block", marginBottom: 2 }}>
                {shop.verificationStatus === "not_submitted" && "Showroom Onboarding Draft In Progress — Submission Required"}
                {shop.verificationStatus === "submitted" && "Showroom Onboarding Submitted — Pending Verification"}
                {shop.verificationStatus === "under_review" && "Showroom Verification Under Review"}
                {shop.verificationStatus === "rejected" && "Showroom Verification Rejected"}
                {shop.verificationStatus === "suspended" && "Showroom Selling Status Suspended"}
              </strong>
              <span style={{ color: "var(--muted)" }}>
                {shop.verificationStatus === "not_submitted"
                  ? "Your showroom application draft is saved in PostgreSQL. Complete compliance details (optional GSTIN/PAN/BIS) and KYC uploads, then submit for manual Platform Administration review."
                  : "Your public storefront and listings remain hidden from marketplace discovery until a platform administrator verifies the showroom. Meanwhile you can organize your catalogue, configure physical branches, and update showroom details."}
              </span>
              {!branchEligibility.eligible && (
                <div style={{ marginTop: 6, color: "var(--gold-dark)", fontWeight: 600 }}>
                  Action Required for Activation: Configure at least 1 active physical branch &amp; collection counter.
                </div>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canManageBranches && !branchEligibility.eligible && (
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => setSection("branches")}
                >
                  <MapPin size={13} /> Configure Branch
                </button>
              )}
              {isOwner && (
                <Link
                  href={activeShopId ? `/seller/onboarding?shopId=${activeShopId}` : "/seller/onboarding"}
                  className="button button--gold button--sm"
                >
                  <ShieldCheck size={13} />{" "}
                  {shop.verificationStatus === "not_submitted"
                    ? "Resume Onboarding & Submit"
                    : "Onboarding & KYC Vault"}
                </Link>
              )}
              <Link href="/legal/grievance" className="button button--light button--sm">
                Onboarding Support
              </Link>
            </div>
          </div>
        ) : shop ? (
          <div className="demo-banner" style={{ marginBottom: 20 }}>
            <CheckCircle2 size={18} />
            <div style={{ flex: 1 }}>
              <strong>Showroom Verified &amp; Active on Marketplace</strong>
              Your active listings are publicly discoverable in Nagpur marketplace search, categories, and{" "}
              <Link href={`/shops/${shop.slug}`} style={{ fontWeight: 700, textDecoration: "underline" }}>
                /shops/{shop.slug}
              </Link>
              .
            </div>
          </div>
        ) : null}

        {shopError && (
          <div className="panel">
            <ErrorState title="Could not load showroom workspace" message={shopError} onRetry={() => void refreshShopWorkspace(activeShopId)} />
          </div>
        )}

        {/* SECTION 1: OVERVIEW (or Restricted / Onboarding Gate) */}
        {effectiveSection === "overview" && sellerAccessTier === "restricted" && (
          <div className="panel" style={{ padding: 28, borderColor: "var(--red)" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 14, flexWrap: "wrap" }}>
              <AlertTriangle size={28} color="var(--red)" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ flex: 1, minWidth: 260 }}>
                <h2 style={{ margin: "0 0 8px", color: "var(--red)" }}>
                  {effectiveVerificationStatus === "rejected"
                    ? "Showroom Verification Rejected — Workspace Restricted"
                    : "Showroom Selling Suspended — Restricted Access"}
                </h2>
                <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--ink)", lineHeight: 1.6 }}>
                  {shop?.displayName || activeMembership?.shop.displayName || "This showroom"} currently holds{" "}
                  <strong>verification status: {effectiveVerificationStatus}</strong> and{" "}
                  <strong>selling status: {effectiveSellingStatus}</strong>. Live catalogue publishing, orders,
                  shipments, analytics, and team management remain locked while restricted.
                </p>
                {memberships.length > 1 && (
                  <p style={{ margin: "0 0 14px", fontSize: 12.5, color: "var(--muted)" }}>
                    You belong to multiple showrooms — use the Showroom selector in the sidebar to switch to an active authorized showroom.
                  </p>
                )}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {isOwner && (
                    <Link
                      href={activeShopId ? `/seller/onboarding?shopId=${activeShopId}` : "/seller/onboarding"}
                      className="button button--gold button--sm"
                    >
                      <ShieldCheck size={14} /> Review KYC &amp; Compliance Vault
                    </Link>
                  )}
                  <Link href="/legal/grievance" className="button button--light button--sm">
                    Appeal via Grievance Desk
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}

        {effectiveSection === "overview" && sellerAccessTier !== "restricted" && (
          <>
            <div className="metric-grid">
              <Metric
                icon={<Package size={17} />}
                label="Total Catalogue"
                value={String(productsTotal)}
                foot={`${activeProductsCount} active · ${draftProductsCount} draft (page)`}
              />
              <Metric
                icon={<ClipboardList size={17} />}
                label="Customer Enquiries"
                value={String(enquiries.length)}
                foot={`${pendingEnquiriesCount} pending or in review`}
              />
              <Metric
                icon={<ShieldCheck size={17} />}
                label="Verification Status"
                value={shop?.verificationStatus ?? "—"}
                foot={`Selling status: ${shop?.sellingStatus ?? "pending"}`}
              />
              <Metric
                icon={<MapPin size={17} />}
                label="Physical Branches"
                value={String(branchEligibility.activeBranchCount)}
                foot={
                  branchEligibility.eligible
                    ? `${branchEligibility.totalBranchCount} total · Eligible for activation`
                    : "Add >= 1 active branch for activation"
                }
              />
            </div>

            {/* Module 1: Clear Separation Between Authorised Seller Account & Showroom Storefront */}
            <div
              className="panel"
              style={{
                marginBottom: 20,
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: 0,
              }}
            >
              <div style={{ padding: "16px 18px", borderRight: "1px solid var(--line)" }}>
                <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
                  Authorised Seller Account
                </span>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{user.displayName}</div>
                <div style={{ fontSize: 12.5, color: "var(--muted)", display: "grid", gap: 3 }}>
                  <span>Login Email: {user.email || "—"}</span>
                  <span>Phone: {user.phone || shop?.contactPhone || "Add via Team / Profile"}</span>
                  <span>
                    Role: <strong>{shop?.actorMembershipRole || activeMembership?.role || "member"}</strong>{" "}
                    · Account Status:{" "}
                    <StatusBadge status={user.accountStatus || "active"} />
                  </span>
                </div>
              </div>
              <div style={{ padding: "16px 18px" }}>
                <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
                  Public Showroom Storefront
                </span>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>
                  {shop?.displayName || activeMembership?.shop.displayName || "Showroom"}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--muted)", display: "grid", gap: 3 }}>
                  <span>Owner / Representative: {shop?.ownerRepName || user.displayName}</span>
                  <span>Location: {[shop?.address, shop?.locality].filter(Boolean).join(", ") || "—"}</span>
                  <span>
                    Verification: <StatusBadge status={shop?.verificationStatus || "not_submitted"} />{" "}
                    · Storefront: <StatusBadge status={shop?.sellingStatus || "pending"} />
                  </span>
                </div>
              </div>
            </div>

            {/* Active Benchmark Reference Rates for Jeweller Calculation */}
            {goldRates && (
              <div className="panel" style={{ marginBottom: 20 }}>
                <div className="panel-head">
                  <div>
                    <h2>Active Bullion Benchmark Rates</h2>
                    <p>
                      {goldRates.policySummary.providerLicenseConfirmed
                        ? `Authorised Feed (${goldRates.policySummary.activeProviderCode})`
                        : "Admin Manual Fallback Reference Rates (Automated external feeds remain unactivated until licensed API approval)"}
                    </p>
                  </div>
                  <span className="badge badge--gold">
                    Session: {goldRates.policySummary.rateSelectionSession} · {goldRates.policySummary.taxLabel}{" "}
                    {goldRates.policySummary.taxRatePercent}% ({goldRates.policySummary.taxDisplayMode})
                  </span>
                </div>
                <div className="panel-body">
                  {goldRates.rates.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>
                      No active bullion benchmark rates entered yet. You can still configure fixed prices or custom quotes, or wait for Platform Admin to publish fallback rates.
                    </p>
                  ) : (
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {goldRates.rates.map((r) => (
                        <div
                          key={r.id}
                          style={{
                            border: "1px solid var(--line)",
                            background: "var(--paper-2)",
                            borderRadius: "var(--radius)",
                            padding: "8px 12px",
                            fontSize: 12,
                          }}
                        >
                          <strong>
                            {r.metalType.toUpperCase()} {r.purityCode}
                          </strong>{" "}
                          &middot;{" "}
                          <span style={{ color: "var(--gold-dark)", fontWeight: 800 }}>
                            {formatInrAmount(r.ratePerGram, r.currency)}/g
                          </span>
                          <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>
                            Orig: {r.originalValue}/{r.originalUnit} · {r.rateType} · {niceDate(r.effectiveDate)}
                            {r.isManualFallback ? " · Fallback" : ""}
                            {r.isStale ? " · Stale" : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Module 15: Fashion-First Quick Operations & Low-Stock Alerts */}
            <div className="panel" style={{ marginBottom: 20 }}>
              <div className="panel-head">
                <div>
                  <h2>Fashion-First Storefront &amp; Inventory Alerts</h2>
                  <p>Quick access to direct-buy product creation, hyperlocal same-day rules, and low-stock SKUs.</p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="button button--gold button--sm" onClick={openCreateProductModal}>
                    <Plus size={13} /> Add Product
                  </button>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => {
                      setProductStockFilter("low_stock");
                      setSection("products");
                      void fetchShopProducts(activeShopId, { stockFilter: "low_stock", page: 1 });
                    }}
                  >
                    <Boxes size={13} /> Inventory ({lowStockAlerts.length} Low)
                  </button>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => setSection("orders")}
                  >
                    <ShoppingBag size={13} /> Delivery &amp; Orders
                  </button>
                </div>
              </div>
              {lowStockAlerts.length > 0 && (
                <div className="panel-body">
                  <div style={{ display: "grid", gap: 8 }}>
                    {lowStockAlerts.slice(0, 5).map((alert) => (
                      <div
                        key={alert.inventoryItemId}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "var(--radius)",
                          border:
                            alert.severity === "out_of_stock"
                              ? "1px solid rgba(180,35,24,0.35)"
                              : "1px solid rgba(179,135,56,0.45)",
                          background:
                            alert.severity === "out_of_stock" ? "#fef3f2" : "#fbf3df",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ fontSize: 12.5 }}>
                          <strong>{alert.productTitle}</strong>
                          {alert.variantTitle ? ` · ${alert.variantTitle}` : ""}
                          {alert.sku ? ` (${alert.sku})` : ""}
                          <span style={{ color: "var(--muted)", marginLeft: 8 }}>
                            Available: <strong>{alert.quantityAvailable}</strong> (Threshold:{" "}
                            {alert.lowStockThreshold})
                          </span>
                        </div>
                        <button
                          type="button"
                          className="button button--light button--sm"
                          onClick={() => setInventoryProductId(alert.productId)}
                        >
                          Restock SKU
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
              {/* Recent Enquiries Preview */}
              <div className="panel" style={{ marginBottom: 0 }}>
                <div className="panel-head">
                  <div>
                    <h2>Recent Customer Enquiries</h2>
                    <p>Latest quotation and bespoke consultation requests</p>
                  </div>
                  <button type="button" className="button button--light button--sm" onClick={() => setSection("enquiries")}>
                    Manage All
                  </button>
                </div>
                <div className="panel-body">
                  {enquiriesError ? (
                    <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>{enquiriesError}</p>
                  ) : enquiries.length === 0 ? (
                    <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>No enquiries received yet.</p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {enquiries.slice(0, 5).map((e) => (
                        <div
                          key={e.id}
                          style={{
                            padding: "10px 12px",
                            borderRadius: "var(--radius)",
                            border: "1px solid var(--line)",
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 10,
                            alignItems: "center",
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: 13, display: "block" }}>{e.customerName}</strong>
                            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                              {e.product?.title || "Custom Design Consultation"} · {niceDate(e.createdAt)}
                            </span>
                          </div>
                          <StatusBadge status={e.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Verification Status History */}
              <div className="panel" style={{ marginBottom: 0 }}>
                <div className="panel-head">
                  <div>
                    <h2>Verification Audit Timeline</h2>
                    <p>Platform status history for this showroom</p>
                  </div>
                  <ShieldCheck size={17} color="var(--gold-dark)" />
                </div>
                <div className="panel-body">
                  {!shop?.statusHistory || shop.statusHistory.length === 0 ? (
                    <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>No status transitions recorded yet.</p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {shop.statusHistory.map((h) => (
                        <div
                          key={h.id}
                          style={{
                            padding: "10px 12px",
                            borderRadius: "var(--radius)",
                            background: "var(--paper-2)",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <strong style={{ fontSize: 12 }}>
                              {h.oldStatus || "initial"} → {h.newStatus}
                            </strong>
                            <span style={{ fontSize: 11, color: "var(--muted)" }}>{niceDate(h.createdAt)}</span>
                          </div>
                          {h.reason && (
                            <p style={{ margin: "4px 0 0", fontSize: 11.5, color: "var(--muted)" }}>{h.reason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* SECTION 2: PRODUCTS & MEDIA */}
        {effectiveSection === "products" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>
                  Showroom Product Catalogue ({productsTotal} total
                  {productsTotal !== products.length ? ` · ${products.length} on page` : ""})
                </h2>
                <p>
                  Manage 6-state lifecycle transitions, branch/pool inventory tracking, normalized SKUs, and private media gallery.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => void handleExportShopCatalogue()}
                >
                  <Download size={13} /> Export CSV
                </button>
                {canCreateCatalogue && (
                  <button type="button" className="button button--gold button--sm" onClick={openCreateProductModal}>
                    <Plus size={13} /> New Jewellery Item
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchShopProducts(activeShopId, { page: 1, search: productQuery });
              }}
              className="panel-body"
              style={{
                borderBottom: "1px solid var(--line)",
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <label className="search-field" style={{ flex: "1 1 220px", margin: 0 }}>
                <Search size={14} className="search-icon" />
                <input
                  placeholder="Search title, SKU, description, or attribute..."
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                />
              </label>

              <button type="submit" className="button button--light button--sm">
                Search
              </button>

              <select
                aria-label="Filter by category"
                className="select"
                value={productCategoryFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setProductCategoryFilter(val);
                  void fetchShopProducts(activeShopId, { page: 1, categoryId: val });
                }}
              >
                <option value="all">All Categories &amp; Subtypes</option>
                {categories.map((c) => {
                  const prefix =
                    c.taxonomyLevel === "product_type"
                      ? "—— "
                      : c.taxonomyLevel === "subcategory"
                      ? "— "
                      : "";
                  return (
                    <option key={c.id} value={c.id}>
                      {prefix}
                      {c.name}
                    </option>
                  );
                })}
              </select>

              <select
                aria-label="Filter by lifecycle status"
                className="select"
                value={productStatusFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setProductStatusFilter(val);
                  void fetchShopProducts(activeShopId, { page: 1, status: val });
                }}
              >
                <option value="all">All Lifecycle States</option>
                <option value="draft">Draft</option>
                <option value="pending_review">Pending Review</option>
                <option value="rejected">Rejected / Changes Requested</option>
                <option value="active">Published (Active)</option>
                <option value="inactive">Inactive (Paused)</option>
                <option value="archived">Archived</option>
              </select>

              <select
                aria-label="Filter by availability"
                className="select"
                value={productAvailabilityFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setProductAvailabilityFilter(val);
                  void fetchShopProducts(activeShopId, { page: 1, availabilityStatus: val });
                }}
              >
                <option value="all">All Availability</option>
                <option value="available">Available in Showroom</option>
                <option value="in_stock">In Stock</option>
                <option value="low_stock">Low Stock</option>
                <option value="made_to_order">Made to Order</option>
                <option value="custom_order">Custom Order</option>
                <option value="on_enquiry">Available on Enquiry</option>
                <option value="reserved">Reserved</option>
                <option value="out_of_stock">Out of Stock</option>
                <option value="unavailable">Unavailable</option>
              </select>

              <select
                aria-label="Filter by stock level"
                className="select"
                value={productStockFilter}
                onChange={(e) => {
                  const val = e.target.value as
                    | "all"
                    | "low_stock"
                    | "out_of_stock"
                    | "in_stock"
                    | "non_tracked";
                  setProductStockFilter(val);
                  void fetchShopProducts(activeShopId, { page: 1, stockFilter: val });
                }}
              >
                <option value="all">All Stock Alerts</option>
                <option value="in_stock">In Stock (Tracked)</option>
                <option value="low_stock">Low Stock Alert</option>
                <option value="out_of_stock">Out of Stock (0 Avail)</option>
                <option value="non_tracked">Made-to-Order / Non-Tracked</option>
              </select>

              <select
                aria-label="Sort products"
                className="select"
                value={productSort}
                onChange={(e) => {
                  const val = e.target.value;
                  setProductSort(val);
                  void fetchShopProducts(activeShopId, { page: 1, sort: val });
                }}
              >
                <option value="updated_at:desc">Recently Updated</option>
                <option value="created_at:desc">Newest Added</option>
                <option value="title:asc">Title (A–Z)</option>
                <option value="gross_weight:desc">Gross Weight (High–Low)</option>
                <option value="gross_weight:asc">Gross Weight (Low–High)</option>
              </select>

              {(productQuery ||
                productCategoryFilter !== "all" ||
                productStatusFilter !== "all" ||
                productAvailabilityFilter !== "all" ||
                productStockFilter !== "all" ||
                productSort !== "updated_at:desc") && (
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => {
                    setProductQuery("");
                    setProductCategoryFilter("all");
                    setProductStatusFilter("all");
                    setProductAvailabilityFilter("all");
                    setProductStockFilter("all");
                    setProductSort("updated_at:desc");
                    void fetchShopProducts(activeShopId, {
                      page: 1,
                      search: "",
                      categoryId: "all",
                      status: "all",
                      availabilityStatus: "all",
                      stockFilter: "all",
                      sort: "updated_at:desc",
                    });
                  }}
                >
                  Reset Filters
                </button>
              )}
            </form>

            {/* Bulk Action Toolbar */}
            {selectedProductIds.length > 0 && (canUpdateCatalogue || canArchiveCatalogue) && (
              <div
                style={{
                  background: "var(--paper-2)",
                  borderBottom: "1px solid var(--line)",
                  padding: "10px 16px",
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                  {selectedProductIds.length} item{selectedProductIds.length === 1 ? "" : "s"} selected
                </span>
                <select
                  aria-label="Bulk target status"
                  className="select"
                  value={bulkNextStatus}
                  onChange={(e) => setBulkNextStatus(e.target.value as ProductStatus)}
                  disabled={runningBulk}
                >
                  {canUpdateCatalogue && <option value="draft">Move to Draft</option>}
                  {canUpdateCatalogue && <option value="pending_review">Submit for Review</option>}
                  {canUpdateCatalogue && <option value="active">Publish Active</option>}
                  {canUpdateCatalogue && <option value="inactive">Pause (Inactive)</option>}
                  {canArchiveCatalogue && <option value="archived">Archive</option>}
                </select>
                <input
                  type="text"
                  placeholder="Optional bulk audit reason..."
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  disabled={runningBulk}
                  style={{
                    flex: "1 1 180px",
                    maxWidth: 260,
                    background: "var(--paper)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: "6px 10px",
                    fontSize: 12,
                  }}
                />
                <button
                  type="button"
                  className="button button--gold button--sm"
                  disabled={
                    runningBulk ||
                    (bulkNextStatus === "archived" ? !canArchiveCatalogue : !canUpdateCatalogue)
                  }
                  onClick={() => void handleApplyBulkLifecycle()}
                >
                  {runningBulk ? "Applying..." : "Apply Bulk Update"}
                </button>
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  disabled={runningBulk}
                  onClick={() => setSelectedProductIds([])}
                >
                  Clear Selection
                </button>
              </div>
            )}

            {productsLoading ? (
              <LoadingState message="Loading showroom products..." />
            ) : productsError ? (
              <ErrorState title="Could not load catalogue" message={productsError} onRetry={() => void refreshProductsOnly()} />
            ) : products.length === 0 ? (
              <EmptyState
                icon={Gem}
                title="No jewellery items match your filters"
                description="Add your first jewellery piece manually, reset filters, or import multiple rows via CSV."
                action={
                  canCreateCatalogue
                    ? {
                        label: "Add Jewellery Item",
                        onClick: openCreateProductModal,
                      }
                    : undefined
                }
              />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 32 }}>
                          <input
                            type="checkbox"
                            aria-label="Select all items on current page"
                            checked={
                              products.length > 0 &&
                              products.every((item) => selectedProductIds.includes(item.id))
                            }
                            onChange={toggleSelectAllPageProducts}
                          />
                        </th>
                        <th>Piece</th>
                        <th>Category &amp; Specs</th>
                        <th>Weights</th>
                        <th>Pricing &amp; Benchmark</th>
                        <th>Inventory &amp; Availability</th>
                        <th>Lifecycle Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p) => {
                        const purity = getProductAttribute(p, "purity");
                        const hallmark = getProductAttribute(p, "hallmark");
                        const huid = getProductAttribute(p, "huid");
                        const photoCount = p.images?.length ?? 0;
                        const cardPrice = formatCardPriceInfo(p.pricingSummary);
                        const sellerRef = p.sellerPricing;
                        const invSum = p.inventorySummary;
                        const isBusy = busyProductId === p.id;
                        return (
                          <tr key={p.id}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Select ${p.title}`}
                                checked={selectedProductIds.includes(p.id)}
                                onChange={() => toggleProductSelection(p.id)}
                              />
                            </td>
                            <td>
                              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <img
                                  src={getProductPrimaryImage(p)}
                                  alt={p.title}
                                  style={{
                                    width: 48,
                                    height: 48,
                                    objectFit: "cover",
                                    borderRadius: 6,
                                    border: "1px solid var(--line)",
                                    flexShrink: 0,
                                  }}
                                />
                                <div>
                                  <strong style={{ display: "block", fontSize: 13 }}>{p.title}</strong>
                                  <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                    {p.sku ? `SKU: ${p.sku} · ` : ""}
                                    {photoCount} photo{photoCount === 1 ? "" : "s"}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600 }}>
                                {p.taxonomy?.displayPath || p.category?.name || "Uncategorized"}
                              </div>
                              <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                {[purity, hallmark, huid ? `HUID ${huid}` : null].filter(Boolean).join(" · ") ||
                                  "Optional specs"}
                              </span>
                              {p.legacyIncompatibleAttributes && p.legacyIncompatibleAttributes.length > 0 && (
                                <span className="badge badge--warning" style={{ marginTop: 4, display: "inline-flex" }}>
                                  {p.legacyIncompatibleAttributes.length} legacy attr preserved
                                </span>
                              )}
                            </td>
                            <td>{formatWeightGrams(p.grossWeight, p.netWeight)}</td>
                            <td>
                              <strong style={{ display: "block", fontSize: 12.5 }}>{cardPrice.primaryLabel}</strong>
                              <span style={{ fontSize: 10.5, color: "var(--muted)", display: "block" }}>
                                {cardPrice.secondaryLabel}
                              </span>
                              {sellerRef?.pricingMode === "manual_fixed" && sellerRef.calculatedDynamicTotal && (
                                <span style={{ fontSize: 10.5, color: "var(--gold-dark)", display: "block", marginTop: 2 }}>
                                  Calc. Ref: {formatInrAmount(sellerRef.calculatedDynamicTotal, sellerRef.currency)}
                                </span>
                              )}
                              {(() => {
                                const pPolicy = resolveProductPurchasePolicy(p);
                                return (
                                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                                    <span
                                      className={`badge ${
                                        pPolicy.canDirectBuy ? "badge--success" : "badge--gold"
                                      }`}
                                      style={{ fontSize: 9.5 }}
                                    >
                                      {pPolicy.canDirectBuy
                                        ? pPolicy.canRequestQuotation
                                          ? "Direct Buy + Quote"
                                          : "Direct Buy"
                                        : "Quotation Only"}
                                    </span>
                                    <span className="badge badge--light" style={{ fontSize: 9.5 }}>
                                      {p.fulfilmentOptions === "both"
                                        ? "Collect + Deliver"
                                        : p.fulfilmentOptions === "deliver_only"
                                          ? "Deliver Only"
                                          : "Collect Only"}
                                    </span>
                                  </div>
                                );
                              })()}
                            </td>
                            <td>
                              <div style={{ display: "grid", gap: 4 }}>
                                <span className="badge badge--info">{formatAvailabilityLabel(p.availabilityStatus)}</span>
                                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                  {formatStockModeLabel(p.stockMode)}
                                </span>
                                {invSum && invSum.trackInventory && (
                                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                                    <span style={{ fontSize: 11, fontWeight: 700 }}>
                                      {invSum.totalAvailable} avail / {invSum.totalOnHand} on-hand
                                    </span>
                                    {invSum.isOutOfStock && (
                                      <span className="badge badge--danger" style={{ fontSize: 10 }}>
                                        Out of Stock
                                      </span>
                                    )}
                                    {!invSum.isOutOfStock && invSum.isLowStock && (
                                      <span className="badge badge--warning" style={{ fontSize: 10 }}>
                                        Low Stock
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "grid", gap: 4 }}>
                                <StatusBadge status={p.status} label={formatProductStatusLabel(p.status)} />
                                {p.status === "rejected" && p.statusReason && (
                                  <span style={{ fontSize: 10.5, color: "var(--red)", maxWidth: 180 }}>
                                    Note: {p.statusReason}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                {canReadInventory && (
                                  <button
                                    type="button"
                                    className="button button--light button--sm"
                                    onClick={() => setInventoryProductId(p.id)}
                                    title="Manage stock & branch locations"
                                  >
                                    <Boxes size={12} /> Stock
                                  </button>
                                )}
                                {canManagePricing && (
                                  <button
                                    type="button"
                                    className="button button--gold button--sm"
                                    onClick={() => void openPricingModal(p)}
                                  >
                                    <IndianRupee size={12} /> Pricing
                                  </button>
                                )}
                                {canUpdateCatalogue && (
                                  <>
                                    <button
                                      type="button"
                                      className="button button--light button--sm"
                                      onClick={() => openMediaModal(p.id)}
                                    >
                                      <ImagePlus size={12} /> Photos
                                    </button>
                                    <button
                                      type="button"
                                      className="button button--light button--sm"
                                      onClick={() => openEditProductModal(p)}
                                    >
                                      <Edit3 size={12} /> Edit
                                    </button>
                                  </>
                                )}
                                {canCreateCatalogue && (
                                  <button
                                    type="button"
                                    className="button button--light button--sm"
                                    disabled={isBusy}
                                    onClick={() => void handleDuplicateProduct(p)}
                                    title="Duplicate into a new Draft item"
                                  >
                                    <Copy size={12} /> Copy
                                  </button>
                                )}
                                {canUpdateCatalogue && (p.status === "draft" || p.status === "inactive") && (
                                  <>
                                    <button
                                      type="button"
                                      className="button button--gold button--sm"
                                      disabled={isBusy}
                                      onClick={() => void handleLifecycleTransition(p, "active")}
                                    >
                                      Publish
                                    </button>
                                    <button
                                      type="button"
                                      className="button button--light button--sm"
                                      disabled={isBusy}
                                      onClick={() => void handleLifecycleTransition(p, "pending_review")}
                                      title="Submit for platform moderation review"
                                    >
                                      <Send size={11} /> Review
                                    </button>
                                  </>
                                )}
                                {canUpdateCatalogue && p.status === "rejected" && (
                                  <>
                                    <button
                                      type="button"
                                      className="button button--light button--sm"
                                      disabled={isBusy}
                                      onClick={() => void handleLifecycleTransition(p, "draft")}
                                    >
                                      To Draft
                                    </button>
                                    <button
                                      type="button"
                                      className="button button--gold button--sm"
                                      disabled={isBusy}
                                      onClick={() => void handleLifecycleTransition(p, "pending_review")}
                                    >
                                      <Send size={11} /> Resubmit
                                    </button>
                                  </>
                                )}
                                {canUpdateCatalogue && p.status === "active" && (
                                  <button
                                    type="button"
                                    className="button button--quiet button--sm"
                                    disabled={isBusy}
                                    onClick={() => void handleLifecycleTransition(p, "inactive")}
                                    title="Temporarily pause public visibility"
                                  >
                                    <PauseCircle size={12} /> Pause
                                  </button>
                                )}
                                {canUpdateCatalogue && p.status === "pending_review" && (
                                  <button
                                    type="button"
                                    className="button button--quiet button--sm"
                                    disabled={isBusy}
                                    onClick={() => void handleLifecycleTransition(p, "draft")}
                                  >
                                    Withdraw
                                  </button>
                                )}
                                {canUpdateCatalogue && p.status === "archived" && (
                                  <button
                                    type="button"
                                    className="button button--gold button--sm"
                                    disabled={isBusy}
                                    onClick={() => void handleRestoreProduct(p)}
                                  >
                                    <RotateCcw size={12} /> Restore Draft
                                  </button>
                                )}
                                {canArchiveCatalogue && p.status !== "archived" && (
                                  <button
                                    type="button"
                                    className="button button--danger button--sm"
                                    disabled={isBusy}
                                    onClick={() => void handleArchiveProduct(p)}
                                    title="Archive listing"
                                  >
                                    <Archive size={12} />
                                  </button>
                                )}
                                {canArchiveCatalogue && p.status === "draft" && (
                                  <button
                                    type="button"
                                    className="button button--danger button--sm"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteUnreferencedDraft(p)}
                                    title="Delete unreferenced draft"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                                {shop?.sellingStatus === "active" && p.status === "active" && (
                                  <Link
                                    href={`/product/${getProductPathId(p)}`}
                                    className="button button--quiet button--sm"
                                    title="View public product page"
                                  >
                                    <Eye size={12} />
                                  </Link>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {productsTotalPages > 1 && (
                  <div
                    style={{
                      padding: "12px 16px",
                      borderTop: "1px solid var(--line)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ color: "var(--muted)" }}>
                      Page {productPage} of {productsTotalPages} · Showing {products.length} of {productsTotal} items
                    </span>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="button button--light button--sm"
                        disabled={productPage <= 1 || productsLoading}
                        onClick={() => void fetchShopProducts(activeShopId, { page: productPage - 1 })}
                      >
                        <ChevronLeft size={13} /> Previous
                      </button>
                      <button
                        type="button"
                        className="button button--light button--sm"
                        disabled={productPage >= productsTotalPages || productsLoading}
                        onClick={() => void fetchShopProducts(activeShopId, { page: productPage + 1 })}
                      >
                        Next <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* SECTION 3: BULK CATALOGUE ONBOARDING (CSV / XLSX + ZIP PHOTO MATCHING + BATCH PUBLISH) */}
        {effectiveSection === "bulk_import" && (
          <div style={{ display: "grid", gap: 20 }}>
            <div className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-head">
                <div>
                  <h2>Bulk Product &amp; Photo Onboarding</h2>
                  <p>
                    Upload CSV or Excel (.xlsx) sheets alongside a ZIP archive of SKU photos (e.g.{" "}
                    <code>DJ001_1.jpg</code>), preview row &amp; image validation, and import in safe batches.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <a
                    href="/api/seller/bulk-import/template?format=xlsx"
                    className="button button--gold button--sm"
                    download="aurivon_catalogue_import_template.xlsx"
                  >
                    <Download size={13} /> Excel Template (.xlsx)
                  </a>
                  <a
                    href="/api/seller/bulk-import/template?format=csv"
                    className="button button--light button--sm"
                    download="aurivon_catalogue_import_template.csv"
                  >
                    <Download size={13} /> CSV Template (.csv)
                  </a>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => void handleExportShopCatalogue()}
                  >
                    <FileSpreadsheet size={13} /> Export Current CSV
                  </button>
                </div>
              </div>

              <div className="panel-body" style={{ display: "grid", gap: 16 }}>
                <div className="inline-note">
                  <strong>Supported Spreadsheet Columns:</strong>{" "}
                  <code>
                    SKU, Product Name, Category, Subcategory, Jewellery Material, Purity / Karat, Gross Weight, Net Weight,
                    Stone Type, Description, Price, Pricing Mode (manual_fixed / dynamic_metal / quote_only), Stock Quantity,
                    Availability, Purchase Mode (DIRECT_PURCHASE / QUOTATION_REQUIRED / both), Fulfilment Options,
                    Customisation Availability (Yes/No), Product Image Filenames, Status
                  </code>
                  <div style={{ marginTop: 6, color: "var(--muted)" }}>
                    <strong>Category-Aware &amp; Safe:</strong> Fashion/artificial pieces do not require purity or weight.
                    Photos upload to private showroom storage matched by exact filename or SKU prefix (e.g.{" "}
                    <code>DJ001_1.jpg</code> &rarr; primary photo, <code>DJ001_2.jpg</code> &rarr; gallery).
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                    gap: 14,
                  }}
                >
                  <div
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 12,
                      background: "var(--paper-2)",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 12.5 }}>1. Product Spreadsheet (.csv or .xlsx)</strong>
                    <input
                      ref={csvFileInputRef}
                      type="file"
                      accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      onChange={handleCsvFileSelected}
                      disabled={!canImportCatalogue || importingCsv}
                    />
                    {csvFileName && <span className="badge badge--gold">Loaded: {csvFileName}</span>}
                  </div>

                  <div
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 12,
                      background: "var(--paper-2)",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 12.5 }}>2. Product Photos ZIP (.zip — optional)</strong>
                    <input
                      ref={bulkZipInputRef}
                      type="file"
                      accept=".zip,application/zip"
                      onChange={handleBulkZipSelected}
                      disabled={!canImportCatalogue || importingCsv || uploadingBulkImagesOnly}
                    />
                    {bulkZipFile && (
                      <span className="badge badge--gold">
                        ZIP: {bulkZipFile.name} ({availableImageNames.length} image files detected)
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 12,
                      background: "var(--paper-2)",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 12.5 }}>Or Select Multiple Image Files</strong>
                    <input
                      ref={bulkImagesInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleBulkLooseImagesSelected}
                      disabled={!canImportCatalogue || importingCsv || uploadingBulkImagesOnly}
                    />
                    {bulkLooseImages.length > 0 && (
                      <span className="badge badge--info">{bulkLooseImages.length} photo(s) selected</span>
                    )}
                  </div>
                </div>

                {!xlsxBase64 && (
                  <div className="form-field">
                    <label htmlFor="csv-textarea">Or Paste CSV Rows Directly</label>
                    <textarea
                      id="csv-textarea"
                      rows={6}
                      placeholder="Paste CSV rows here or choose a .csv / .xlsx file above..."
                      value={csvContent}
                      onChange={(e) => {
                        setCsvContent(e.target.value);
                        setCsvPreview(null);
                      }}
                      disabled={!canImportCatalogue || importingCsv}
                      style={{ fontFamily: "monospace", fontSize: 12 }}
                    />
                  </div>
                )}

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={forceImportAsDraft}
                    onChange={(e) => {
                      setForceImportAsDraft(e.target.checked);
                      setCsvPreview(null);
                    }}
                    disabled={importingCsv}
                  />
                  Import all valid products as Drafts first for review before publishing
                </label>

                {importProgress && (
                  <div
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 12,
                      background: "var(--paper-2)",
                      display: "grid",
                      gap: 6,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 700 }}>
                      <span>{importProgress.label}</span>
                      <span>
                        {importProgress.total > 0
                          ? `${Math.min(100, Math.round((importProgress.completed / importProgress.total) * 100))}%`
                          : "100%"}
                      </span>
                    </div>
                    <div
                      style={{
                        height: 8,
                        borderRadius: 999,
                        background: "var(--line)",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          height: "100%",
                          width: `${
                            importProgress.total > 0
                              ? Math.min(100, Math.round((importProgress.completed / importProgress.total) * 100))
                              : 100
                          }%`,
                          background: "var(--gold)",
                          transition: "width 0.2s ease",
                        }}
                      />
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="button button--light"
                    disabled={!canImportCatalogue || validatingCsv || importingCsv || (!csvContent.trim() && !xlsxBase64)}
                    onClick={() => void handleValidateCsv()}
                  >
                    <Check size={14} /> {validatingCsv ? "Validating..." : "Validate & Preview Rows"}
                  </button>
                  <button
                    type="button"
                    className="button button--gold"
                    disabled={!canImportCatalogue || importingCsv || !csvPreview || csvPreview.validCount === 0}
                    onClick={() => void handleExecuteCsvImport()}
                  >
                    <Upload size={14} />{" "}
                    {importingCsv
                      ? "Importing Batches..."
                      : `Confirm & Import ${csvPreview?.validCount ?? 0} Product${csvPreview?.validCount === 1 ? "" : "s"}`}
                  </button>
                  {(bulkZipFile || bulkLooseImages.length > 0) && !csvPreview && (
                    <button
                      type="button"
                      className="button button--light"
                      disabled={!canImportCatalogue || uploadingBulkImagesOnly || importingCsv}
                      onClick={() => void handleUploadImagesToExistingSkus()}
                    >
                      <ImagePlus size={14} />{" "}
                      {uploadingBulkImagesOnly ? "Matching & Uploading..." : "Match & Upload Photos to Existing SKUs"}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {lastImportSummary && (
              <div className="panel" style={{ marginBottom: 0 }}>
                <div className="panel-head">
                  <div>
                    <h2>Import Summary &amp; Photo Match Report</h2>
                    <p>
                      Products created: <strong>{lastImportSummary.importedCount}</strong> · Rows skipped:{" "}
                      <strong>{lastImportSummary.errorCount}</strong>
                      {lastImportSummary.imageSummary
                        ? ` · Photos uploaded: ${lastImportSummary.imageSummary.uploadedCount} across ${lastImportSummary.imageSummary.linkedProductsCount} product(s)`
                        : ""}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {lastImportSummary.createdProductIds.length > 0 && canUpdateCatalogue && (
                      <button
                        type="button"
                        className="button button--gold button--sm"
                        disabled={publishingImportedDrafts}
                        onClick={() => void handlePublishImportedDrafts(lastImportSummary.createdProductIds)}
                      >
                        <Power size={13} />{" "}
                        {publishingImportedDrafts
                          ? "Publishing..."
                          : `Bulk Publish ${lastImportSummary.createdProductIds.length} Drafts`}
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button--light button--sm"
                      onClick={() => setSection("products")}
                    >
                      Review in Catalogue
                    </button>
                  </div>
                </div>
                {lastImportSummary.imageSummary && (
                  <div className="panel-body" style={{ display: "grid", gap: 8, fontSize: 12.5 }}>
                    {lastImportSummary.imageSummary.unmatchedFilenames.length > 0 && (
                      <div className="inline-note">
                        <strong>Unmatched image filenames ({lastImportSummary.imageSummary.unmatchedFilenames.length}):</strong>{" "}
                        {lastImportSummary.imageSummary.unmatchedFilenames.slice(0, 15).join(", ")}
                      </div>
                    )}
                    {lastImportSummary.imageSummary.invalidFiles.length > 0 && (
                      <div className="inline-note" style={{ borderColor: "var(--red)", color: "var(--red)" }}>
                        <strong>Rejected files ({lastImportSummary.imageSummary.invalidFiles.length}):</strong>{" "}
                        {lastImportSummary.imageSummary.invalidFiles
                          .slice(0, 10)
                          .map((f) => `${f.filename} (${f.reason})`)
                          .join("; ")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {csvPreview && (
              <div className="panel" style={{ marginBottom: 0 }}>
                <div className="panel-head">
                  <div>
                    <h2>Import Validation Preview</h2>
                    <p>
                      Detected: <strong>{csvPreview.totalRows}</strong> · Valid:{" "}
                      <strong style={{ color: "var(--green)" }}>{csvPreview.validCount}</strong> · Errors:{" "}
                      <strong style={{ color: csvPreview.errorCount > 0 ? "var(--red)" : undefined }}>
                        {csvPreview.errorCount}
                      </strong>{" "}
                      · Duplicate SKUs: <strong>{csvPreview.duplicateSkuCount}</strong> · Missing Required:{" "}
                      <strong>{csvPreview.missingRequiredCount}</strong> · Invalid Price/Weight:{" "}
                      <strong>{csvPreview.invalidPriceWeightCount}</strong>
                      {availableImageNames.length > 0 && (
                        <>
                          {" "}
                          · Matched Photos: <strong>{csvPreview.matchedImagesCount}</strong> · Missing Photos:{" "}
                          <strong>{csvPreview.missingImagesCount}</strong>
                        </>
                      )}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {csvPreview.failedRows.length > 0 && (
                      <button
                        type="button"
                        className="button button--danger button--sm"
                        onClick={handleDownloadFailedRowsCsv}
                      >
                        <Download size={13} /> Download Failed Rows ({csvPreview.failedRows.length})
                      </button>
                    )}
                    <span className={`badge ${csvPreview.isAllValid ? "badge--success" : "badge--warning"}`}>
                      {csvPreview.isAllValid ? "All Rows Valid" : `${csvPreview.errorCount} Validation Issue(s)`}
                    </span>
                  </div>
                </div>

                {csvPreview.rowErrors.length > 0 && (
                  <div className="table-wrap" style={{ borderBottom: "1px solid var(--line)" }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Row #</th>
                          <th>SKU</th>
                          <th>Field</th>
                          <th>Error Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {csvPreview.rowErrors.map((err, i) => (
                          <tr key={`${err.rowIndex}-${err.field}-${i}`}>
                            <td>Row {err.rowIndex}</td>
                            <td>
                              <code>{err.sku || "—"}</code>
                            </td>
                            <td>
                              <code>{err.field}</code>
                            </td>
                            <td style={{ color: "var(--red)" }}>{err.error}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {csvPreview.stagedRecords.length > 0 && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Row #</th>
                          <th>SKU</th>
                          <th>Product Name</th>
                          <th>Material &amp; Price</th>
                          <th>Purchase Mode</th>
                          <th>Images</th>
                          <th>Import Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {csvPreview.stagedRecords.slice(0, 100).map((rec) => (
                          <tr key={rec.previewId}>
                            <td>Row {rec.rowIndex}</td>
                            <td>
                              <code>{rec.sku || "—"}</code>
                            </td>
                            <td>
                              <strong>{rec.title}</strong>
                            </td>
                            <td>
                              {rec.price ? formatInrAmount(rec.price) : rec.pricingMode === "dynamic_metal" ? "Dynamic Rate" : "Quote / Unpriced"}
                              {rec.grossWeight ? ` · ${rec.grossWeight}g` : ""}
                            </td>
                            <td>{rec.purchaseMode || "smart default"}</td>
                            <td>
                              {rec.matchedImageFilenames && rec.matchedImageFilenames.length > 0
                                ? `${rec.matchedImageFilenames.length} matched`
                                : rec.imageFilenames && rec.imageFilenames.length > 0
                                  ? `0/${rec.imageFilenames.length} missing`
                                  : "No photos"}
                            </td>
                            <td>
                              <StatusBadge status={forceImportAsDraft ? "draft" : rec.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* SECTION 4: CUSTOMER ENQUIRIES & BESPOKE WORKSPACE */}
        {effectiveSection === "enquiries" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Showroom Enquiries &amp; Custom Requests ({enquiriesTotalCount})</h2>
                <p>
                  Manage product enquiries, bespoke briefs with reference photos, team assignment, internal notes, and formal quotations.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => void refreshEnquiriesOnly()}
                  disabled={enquiriesLoading}
                >
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
            </div>

            {/* Bucket Tabs + Multi-Filter Bar */}
            <div
              className="panel-body"
              style={{
                borderBottom: "1px solid var(--line)",
                display: "grid",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[
                  { id: "all" as const, label: `All (${enquiriesCounts.all})` },
                  { id: "unanswered" as const, label: `Unanswered (${enquiriesCounts.unanswered})` },
                  { id: "completed" as const, label: `Responded / Completed (${enquiriesCounts.completed})` },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`button button--sm ${enquiryBucket === b.id ? "button--gold" : "button--light"}`}
                    onClick={() => {
                      setEnquiryBucket(b.id);
                      setEnquiriesPage(1);
                      void refreshEnquiriesOnly(activeShopId, { bucket: b.id, page: 1 });
                    }}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <label className="search-field" style={{ flex: "1 1 220px", margin: 0 }}>
                  <Search size={14} className="search-icon" />
                  <input
                    placeholder="Search reference (ENQ-), customer, email, item..."
                    value={enquirySearch}
                    onChange={(e) => setEnquirySearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        setEnquiriesPage(1);
                        void refreshEnquiriesOnly(activeShopId, { search: enquirySearch, page: 1 });
                      }
                    }}
                  />
                </label>
                <select
                  aria-label="Filter enquiries by status"
                  className="select"
                  value={enquiryFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEnquiryFilter(val);
                    setEnquiriesPage(1);
                    void refreshEnquiriesOnly(activeShopId, { status: val, page: 1 });
                  }}
                >
                  <option value="all">All Statuses</option>
                  {ENQUIRY_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter enquiries by type"
                  className="select"
                  value={enquiryTypeFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEnquiryTypeFilter(val);
                    setEnquiriesPage(1);
                    void refreshEnquiriesOnly(activeShopId, { enquiryType: val, page: 1 });
                  }}
                >
                  <option value="all">All Types</option>
                  <option value="product_enquiry">Product Enquiries</option>
                  <option value="custom_design">Custom Design Requests</option>
                </select>
                <select
                  aria-label="Filter enquiries by assignee"
                  className="select"
                  value={enquiryAssigneeFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEnquiryAssigneeFilter(val);
                    setEnquiriesPage(1);
                    void refreshEnquiriesOnly(activeShopId, { assignedMembershipId: val, page: 1 });
                  }}
                >
                  <option value="all">All Team Members</option>
                  <option value="unassigned">Unassigned Only</option>
                  {assignableMembers.map((m) => (
                    <option key={m.membershipId} value={m.membershipId}>
                      {m.displayName} ({m.role})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => {
                    setEnquiriesPage(1);
                    void refreshEnquiriesOnly(activeShopId, { page: 1 });
                  }}
                >
                  Apply
                </button>
              </div>
            </div>

            {enquiriesLoading ? (
              <LoadingState message="Loading showroom enquiries..." />
            ) : enquiriesError ? (
              <ErrorState
                title="Enquiries unavailable"
                message={enquiriesError}
                onRetry={() => void refreshEnquiriesOnly()}
              />
            ) : filteredEnquiries.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title="No enquiries match this filter"
                description="Customer product enquiries and bespoke requests routed to your showroom will appear here."
              />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Ref &amp; Customer</th>
                        <th>Type &amp; Specification</th>
                        <th>Message, Notes &amp; Quote</th>
                        <th>Assignee</th>
                        <th>Status</th>
                        <th>Date</th>
                        <th>Workspace</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEnquiries.map((e) => {
                        const reply =
                          typeof e.metadata?.sellerResponse === "string" ? e.metadata.sellerResponse : null;
                        const enqQuotes = quotationsByEnquiry.get(e.id) ?? [];
                        const latestQuote = enqQuotes[0] ?? null;
                        const internalCount = e.internalNotes?.length ?? 0;
                        return (
                          <tr key={e.id}>
                            <td>
                              <code style={{ fontSize: 11, fontWeight: 700, display: "block", marginBottom: 3 }}>
                                {e.referenceNumber}
                              </code>
                              <strong style={{ display: "block" }}>{e.customerName}</strong>
                              <span style={{ fontSize: 11.5, color: "var(--muted)", display: "block" }}>
                                {e.customerEmail}
                              </span>
                              {e.customerPhone && (
                                <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{e.customerPhone}</span>
                              )}
                            </td>
                            <td>
                              <span className="badge badge--gold" style={{ marginBottom: 4 }}>
                                {e.enquiryType === "custom_design" ? (
                                  <>
                                    <Sparkles size={10} /> Custom Design
                                  </>
                                ) : (
                                  "Product Enquiry"
                                )}
                              </span>
                              <div style={{ fontSize: 12, fontWeight: 600 }}>
                                {e.product?.title || e.customRequest?.jewelleryType || "Bespoke Consultation"}
                              </div>
                              {e.customRequest && (
                                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                                  <code>{e.customRequest.referenceNumber}</code>
                                  {e.customRequest.isPartial ? " · Exploratory Brief" : ""}
                                  {e.customRequest.attachments.length > 0
                                    ? ` · ${e.customRequest.attachments.length} photo(s)`
                                    : ""}
                                </div>
                              )}
                            </td>
                            <td style={{ maxWidth: 320 }}>
                              <p style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>{e.message}</p>
                              {reply && (
                                <div
                                  style={{
                                    marginTop: 6,
                                    padding: "6px 8px",
                                    background: "var(--green-soft)",
                                    borderRadius: 6,
                                    fontSize: 11.5,
                                  }}
                                >
                                  <strong style={{ color: "var(--green)" }}>Showroom Reply: </strong>
                                  {reply}
                                </div>
                              )}
                              {internalCount > 0 && (
                                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                                  <Lock size={10} /> {internalCount} private team note{internalCount === 1 ? "" : "s"}
                                </div>
                              )}
                              {latestQuote && (
                                <div
                                  style={{
                                    marginTop: 6,
                                    padding: "6px 8px",
                                    background: "var(--paper-2)",
                                    border: "1px solid var(--line)",
                                    borderRadius: 6,
                                    fontSize: 11.5,
                                  }}
                                >
                                  <strong>
                                    {latestQuote.quotationNumber} v{latestQuote.versionNumber}
                                  </strong>{" "}
                                  · {formatInrAmount(latestQuote.adjustedTotal, latestQuote.currency)}{" "}
                                  <span className="badge badge--gold" style={{ fontSize: 9.5 }}>
                                    {latestQuote.effectiveStatus}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              {e.assignedMember ? (
                                <span className="badge badge--info" style={{ fontSize: 11 }}>
                                  {e.assignedMember.displayName}
                                </span>
                              ) : (
                                <span style={{ fontSize: 11.5, color: "var(--muted)" }}>Unassigned</span>
                              )}
                            </td>
                            <td>
                              <StatusBadge status={e.status} />
                            </td>
                            <td>{niceDate(e.createdAt)}</td>
                            <td>
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                {enquiryCapabilities.canManageQuotations && (
                                  <button
                                    type="button"
                                    className="button button--gold button--sm"
                                    onClick={() => openQuotationModal(e)}
                                  >
                                    <FileText size={12} />{" "}
                                    {latestQuote
                                      ? latestQuote.status === "draft"
                                        ? `Edit Draft (v${latestQuote.versionNumber})`
                                        : `Revise Quote (v${latestQuote.versionNumber})`
                                      : "Issue Quote"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="button button--light button--sm"
                                  onClick={() => openEnquiryModal(e)}
                                >
                                  {enquiryCapabilities.canManageEnquiries ? "Workspace & Reply" : "Inspect Brief"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {enquiriesTotalPages > 1 && (
                  <div
                    style={{
                      padding: "12px 16px",
                      borderTop: "1px solid var(--line)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ color: "var(--muted)" }}>
                      Page {enquiriesPage} of {enquiriesTotalPages} · {enquiriesTotalCount} total
                    </span>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="button button--light button--sm"
                        disabled={enquiriesPage <= 1 || enquiriesLoading}
                        onClick={() => {
                          const p = enquiriesPage - 1;
                          setEnquiriesPage(p);
                          void refreshEnquiriesOnly(activeShopId, { page: p });
                        }}
                      >
                        <ChevronLeft size={13} /> Previous
                      </button>
                      <button
                        type="button"
                        className="button button--light button--sm"
                        disabled={enquiriesPage >= enquiriesTotalPages || enquiriesLoading}
                        onClick={() => {
                          const p = enquiriesPage + 1;
                          setEnquiriesPage(p);
                          void refreshEnquiriesOnly(activeShopId, { page: p });
                        }}
                      >
                        Next <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* SECTION: SHOWROOM ORDERS & FULFILMENT */}
        {effectiveSection === "orders" && activeShopId && (
          <SellerOrdersPanel shopId={activeShopId} />
        )}

        {/* SECTION 5: PHYSICAL BRANCHES & COLLECTION COUNTERS */}
        {effectiveSection === "branches" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Physical Branches &amp; Collection Counters ({branches.length})</h2>
                <p>
                  Configure verified showroom branches, 6-digit Indian PIN codes, optional GPS coordinates,
                  and informational reception / collection counter notes.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => void refreshBranchesOnly()}
                  disabled={branchesLoading}
                >
                  <RefreshCw size={13} /> Refresh
                </button>
                {canManageBranches && (
                  <button type="button" className="button button--gold button--sm" onClick={openCreateBranchModal}>
                    <Plus size={13} /> Add Physical Branch
                  </button>
                )}
              </div>
            </div>

            <div className="panel-body">
              {/* Eligibility & Open Decision 06 Compliance Notice */}
              <div
                style={{
                  background: branchEligibility.eligible ? "var(--green-soft)" : "#fbf3df",
                  border: `1px solid ${branchEligibility.eligible ? "var(--green)" : "var(--gold)"}`,
                  borderRadius: "var(--radius)",
                  padding: "12px 14px",
                  marginBottom: 14,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flex: 1, minWidth: 240 }}>
                  {branchEligibility.eligible ? (
                    <CheckCircle2 size={17} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <AlertTriangle size={17} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <div>
                    <strong style={{ display: "block" }}>
                      {branchEligibility.eligible
                        ? `Activation Eligibility Met (${branchEligibility.activeBranchCount} active branch${
                            branchEligibility.activeBranchCount === 1 ? "" : "es"
                          })`
                        : "Showroom Requires At Least 1 Active Branch Before Activation"}
                    </strong>
                    <span style={{ color: "var(--muted)" }}>
                      {branchEligibility.eligible
                        ? shop?.sellingStatus === "active"
                          ? "Active and verified showrooms must retain at least one active physical branch."
                          : "Branch readiness is satisfied. Marketplace activation remains governed exclusively by Platform Verification."
                        : "Add or reactivate a physical branch counter so Platform Administration can verify and activate this showroom."}
                    </span>
                  </div>
                </div>
                <span className={`badge badge--${branchEligibility.eligible ? "success" : "warning"}`}>
                  {branchEligibility.eligible ? "Eligible for Activation" : "Activation Blocked"}
                </span>
              </div>

              <div
                className="inline-note"
                style={{
                  marginBottom: 18,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Informational Collection Guidance Only:</strong> Collection desk instructions help customers
                  locate your physical reception counter. Appointment slot booking, daily capacity quotas, OTP verification,
                  and automated branch-order routing remain disabled while Platform Policy Decision 06 is open.
                </div>
              </div>

              {!canManageBranches && (
                <div
                  style={{
                    background: "var(--paper-2)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: "10px 14px",
                    marginBottom: 16,
                    fontSize: 12.5,
                  }}
                >
                  <strong>Read-Only View:</strong> Adding, editing, activating, or deactivating branches requires showroom
                  owner authority or explicit <code>branch.manage</code> permission.
                </div>
              )}

              {branchesLoading ? (
                <LoadingState message="Loading showroom physical branches..." />
              ) : branchesError ? (
                <ErrorState
                  title="Could not load showroom branches"
                  message={branchesError}
                  onRetry={() => void refreshBranchesOnly()}
                />
              ) : branches.length === 0 ? (
                <EmptyState
                  icon={MapPin}
                  title="No physical showroom branches configured"
                  description="Add your primary showroom counter or workshop branch with street address, 6-digit PIN code, and phone contact."
                  action={
                    canManageBranches
                      ? {
                          label: "Add First Physical Branch",
                          onClick: openCreateBranchModal,
                        }
                      : undefined
                  }
                />
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                    gap: 16,
                  }}
                >
                  {branches.map((b) => {
                    const isLiveShop =
                      shop?.sellingStatus === "active" || shop?.verificationStatus === "verified";
                    const isProtectedLastActive =
                      isLiveShop &&
                      b.status === "active" &&
                      branchEligibility.activeBranchCount <= 1;
                    const busy = togglingBranchId === b.id;

                    return (
                      <article
                        key={b.id}
                        style={{
                          border: b.isPrimary ? "1.5px solid var(--gold)" : "1px solid var(--line)",
                          borderRadius: "var(--radius)",
                          background: b.status === "active" ? "var(--paper)" : "var(--paper-2)",
                          padding: 16,
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          gap: 14,
                        }}
                      >
                        <div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: 10,
                              flexWrap: "wrap",
                              marginBottom: 10,
                            }}
                          >
                            <div>
                              <h3 style={{ margin: 0, fontSize: 16, display: "flex", alignItems: "center", gap: 6 }}>
                                <Building2 size={15} color="var(--gold-dark)" />
                                <span>{b.name}</span>
                              </h3>
                              {b.slug && (
                                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                  Ref: <code>{b.slug}</code>
                                </span>
                              )}
                            </div>

                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {b.isPrimary && (
                                <span className="badge badge--gold">
                                  <Star size={10} /> Primary
                                </span>
                              )}
                              <span
                                className={`badge badge--${
                                  b.status === "active" ? "success" : "danger"
                                }`}
                              >
                                {b.status === "active" ? "Active" : "Inactive"}
                              </span>
                            </div>
                          </div>

                          <div style={{ display: "grid", gap: 8, fontSize: 12.5 }}>
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                              <MapPin size={14} color="var(--muted)" style={{ flexShrink: 0, marginTop: 2 }} />
                              <div>
                                <div>{b.address || "Street address pending"}</div>
                                <div style={{ color: "var(--muted)", fontSize: 12 }}>
                                  {[b.locality, b.city, b.state].filter(Boolean).join(", ")}
                                  {b.pincode ? ` – ${b.pincode}` : ""}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <Phone size={14} color="var(--muted)" style={{ flexShrink: 0 }} />
                              <span>{b.contactPhone || "No phone recorded"}</span>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 12 }}>
                              <Compass size={14} style={{ flexShrink: 0 }} />
                              <span>
                                {b.latitude !== null && b.longitude !== null
                                  ? `GPS: ${b.latitude.toFixed(6)}, ${b.longitude.toFixed(6)}`
                                  : "GPS coordinates not specified (optional)"}
                              </span>
                            </div>
                          </div>

                          {b.collectionInstructions && (
                            <div
                              style={{
                                marginTop: 12,
                                padding: "9px 11px",
                                borderRadius: 6,
                                background: "var(--paper-2)",
                                border: "1px solid var(--line)",
                                fontSize: 12,
                              }}
                            >
                              <strong style={{ display: "block", fontSize: 11, textTransform: "uppercase", color: "var(--muted)", marginBottom: 3 }}>
                                Collection Desk Instructions (Informational Only)
                              </strong>
                              <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{b.collectionInstructions}</p>
                            </div>
                          )}

                          {isProtectedLastActive && (
                            <p style={{ margin: "10px 0 0", fontSize: 11.5, color: "var(--gold-dark)" }}>
                              Protected sole active branch: live verified showrooms require at least 1 active branch.
                            </p>
                          )}

                          {b.status === "inactive" && (
                            <p style={{ margin: "10px 0 0", fontSize: 11.5, color: "var(--muted)" }}>
                              Inactive branch retained non-destructively to preserve historical records.
                            </p>
                          )}
                        </div>

                        {canManageBranches && (
                          <div
                            style={{
                              borderTop: "1px solid var(--line)",
                              paddingTop: 12,
                              display: "flex",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              className="button button--light button--sm"
                              disabled={busy}
                              onClick={() => openEditBranchModal(b)}
                            >
                              <Edit3 size={12} /> Edit Details
                            </button>

                            {b.status === "active" && !b.isPrimary && (
                              <button
                                type="button"
                                className="button button--light button--sm"
                                disabled={busy}
                                onClick={() => void handleSetPrimaryBranch(b)}
                              >
                                <Star size={12} /> Set Primary
                              </button>
                            )}

                            <button
                              type="button"
                              className={`button button--sm ${
                                b.status === "active" ? "button--danger" : "button--gold"
                              }`}
                              disabled={busy || isProtectedLastActive}
                              title={
                                isProtectedLastActive
                                  ? "Add or activate another branch before deactivating your showroom's sole active branch."
                                  : undefined
                              }
                              onClick={() => void handleToggleBranchStatus(b)}
                            >
                              <Power size={12} />{" "}
                              {busy
                                ? "Updating..."
                                : b.status === "active"
                                ? "Deactivate"
                                : "Reactivate"}
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 5B: TEAM & ACCESS CONTROL (MODULE 04D) */}
        {effectiveSection === "team" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Team &amp; Access Control</h2>
                <p>
                  Manage showroom staff memberships, standardized roles (OWNER / MANAGER / STAFF),
                  and cryptographic staff invitations.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button--light button--sm"
                  disabled={teamLoading}
                  onClick={() => void refreshTeamOnly(activeShopId)}
                >
                  <RefreshCw size={12} /> Refresh Team
                </button>
                {isOwner && (
                  <button
                    type="button"
                    className="button button--gold button--sm"
                    onClick={openInviteTeamModal}
                  >
                    <UserPlus size={13} /> Invite Team Member
                  </button>
                )}
              </div>
            </div>

            <div className="panel-body">
              {/* Open Decision 08 Compliance Notice */}
              <div
                style={{
                  background: "#fbf3df",
                  border: "1px solid var(--gold)",
                  borderRadius: "var(--radius)",
                  padding: "12px 14px",
                  marginBottom: 18,
                  fontSize: 12.5,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <Info size={16} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong style={{ display: "block", marginBottom: 2 }}>
                    Fail-Closed Staff Governance (Decision 08 Open)
                  </strong>
                  <span style={{ color: "var(--ink)" }}>
                    {teamWorkspace?.decisionNotice || DECISION_08_OPEN_NOTICE}
                  </span>
                </div>
              </div>

              {lastInviteDeliveryNotice && (
                <div
                  role="status"
                  style={{
                    background:
                      lastInviteDeliveryNotice.status === "sent"
                        ? "var(--green-soft)"
                        : lastInviteDeliveryNotice.status === "failed"
                        ? "var(--red-soft)"
                        : "var(--paper-2)",
                    border: `1px solid ${
                      lastInviteDeliveryNotice.status === "sent"
                        ? "var(--green)"
                        : lastInviteDeliveryNotice.status === "failed"
                        ? "var(--red)"
                        : "var(--line)"
                    }`,
                    color:
                      lastInviteDeliveryNotice.status === "sent"
                        ? "var(--green)"
                        : lastInviteDeliveryNotice.status === "failed"
                        ? "var(--red)"
                        : "var(--ink)",
                    borderRadius: "var(--radius)",
                    padding: "11px 14px",
                    fontSize: 12.5,
                    marginBottom: 16,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <span>
                    <strong>Email Dispatch Status ({lastInviteDeliveryNotice.status}):</strong>{" "}
                    {lastInviteDeliveryNotice.message}
                  </span>
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    onClick={() => setLastInviteDeliveryNotice(null)}
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {!teamLoading && teamError ? (
                <ErrorState
                  title="Could not load team directory"
                  message={teamError}
                  onRetry={() => void refreshTeamOnly(activeShopId)}
                />
              ) : teamLoading && !teamWorkspace ? (
                <LoadingState message="Loading showroom team & RBAC workspace..." />
              ) : (
                <div style={{ display: "grid", gap: 22 }}>
                  {/* 1. Protected Showroom Owner Section */}
                  <div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 10,
                      }}
                    >
                      <h3 style={{ fontSize: 15, margin: 0 }}>Showroom Owner (Protected Authority)</h3>
                      <span className="badge badge--success">OWNER · Required Active Anchor</span>
                    </div>

                    {teamWorkspace?.owner ? (
                      <div
                        style={{
                          background: "var(--paper-2)",
                          border: "1px solid var(--gold)",
                          borderRadius: "var(--radius)",
                          padding: "14px 16px",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 12,
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 14.5 }}>{teamWorkspace.owner.displayName}</strong>
                            <span className="badge badge--gold">OWNER</span>
                            {teamWorkspace.owner.isCurrentUser && (
                              <span className="badge badge--info">You</span>
                            )}
                          </div>
                          <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3 }}>
                            {teamWorkspace.owner.email || "Primary verified owner"} · Joined{" "}
                            {niceDate(teamWorkspace.owner.joinedAt)}
                          </div>
                        </div>
                        <span style={{ fontSize: 12, color: "var(--gold-dark)", fontWeight: 600 }}>
                          <ShieldCheck size={14} style={{ display: "inline", verticalAlign: "-2px" }} />{" "}
                          Cannot be removed, demoted, or revoked
                        </span>
                      </div>
                    ) : (
                      <div className="inline-note">Active owner record loading...</div>
                    )}
                  </div>

                  {/* 2. Active Staff & Managers */}
                  <div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 10,
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <h3 style={{ fontSize: 15, margin: 0 }}>
                        Active Staff &amp; Managers ({teamWorkspace?.members.length ?? 0})
                      </h3>
                      {!isOwner && (
                        <span style={{ fontSize: 12, color: "var(--muted)" }}>
                          Read-only roster — only Showroom Owners can invite, reassign roles, or revoke access
                        </span>
                      )}
                    </div>

                    {!teamWorkspace || teamWorkspace.members.length === 0 ? (
                      <EmptyState
                        title="No additional staff or managers added yet"
                        description={
                          isOwner
                            ? "Invite verified colleagues with MANAGER or STAFF roles using secure hashed-token invitations."
                            : "No other staff members currently hold active access to this showroom."
                        }
                        action={
                          isOwner
                            ? {
                                label: "Invite Team Member",
                                onClick: openInviteTeamModal,
                              }
                            : undefined
                        }
                      />
                    ) : (
                      <div style={{ display: "grid", gap: 10 }}>
                        {teamWorkspace.members.map((member) => {
                          const busy = busyMemberId === member.membershipId;
                          return (
                            <div
                              key={member.membershipId}
                              style={{
                                border: "1px solid var(--line)",
                                borderRadius: "var(--radius)",
                                background: "var(--paper)",
                                padding: "14px 16px",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: 14,
                              }}
                            >
                              <div style={{ minWidth: 230, flex: 1 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                  <strong style={{ fontSize: 14 }}>{member.displayName}</strong>
                                  <span
                                    className={`badge badge--${
                                      member.standardRole === "MANAGER" ? "info" : "warning"
                                    }`}
                                  >
                                    {member.standardRole}
                                  </span>
                                  {member.isCurrentUser && (
                                    <span className="badge badge--success">Current Session</span>
                                  )}
                                </div>
                                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
                                  {member.email || "No email"} · Active since {niceDate(member.joinedAt)}
                                </div>
                                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 6 }}>
                                  <strong>Permissions:</strong>{" "}
                                  {member.explicitPermissions.length > 0
                                    ? member.explicitPermissions.join(", ")
                                    : "Read-only baseline (catalogue/orders/inventory reads) — write/PII/pricing restricted"}
                                </div>
                              </div>

                              {isOwner && !member.isCurrentUser && (
                                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                  <label
                                    htmlFor={`role-sel-${member.membershipId}`}
                                    style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)" }}
                                  >
                                    Role:
                                  </label>
                                  <select
                                    id={`role-sel-${member.membershipId}`}
                                    className="select"
                                    disabled={busy}
                                    value={member.standardRole === "MANAGER" ? "MANAGER" : "STAFF"}
                                    onChange={(e) =>
                                      void handleChangeTeamMemberRole(
                                        member,
                                        e.target.value as "MANAGER" | "STAFF"
                                      )
                                    }
                                  >
                                    <option value="STAFF">STAFF</option>
                                    <option value="MANAGER">MANAGER</option>
                                  </select>

                                  <button
                                    type="button"
                                    className="button button--danger button--sm"
                                    disabled={busy}
                                    onClick={() => {
                                      setRevokeConfirmMember(member);
                                      setRevokeReasonInput("");
                                    }}
                                  >
                                    <UserMinus size={12} /> Revoke Access
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 3. Cryptographic Staff Invitations (STRICTLY OWNER ONLY) */}
                  {isOwner && teamWorkspace && (
                    <div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: 10,
                          flexWrap: "wrap",
                          gap: 8,
                        }}
                      >
                        <div>
                          <h3 style={{ fontSize: 15, margin: 0 }}>
                            Showroom Invitations ({teamWorkspace.invitations.length})
                          </h3>
                          <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                            Only SHA-256 token hashes are stored.{" "}
                            {teamWorkspace.deliveryConfigured
                              ? "Outbound email delivery is enabled."
                              : "Outbound email provider is currently unconfigured (no simulated delivery)."}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="button button--light button--sm"
                          onClick={openInviteTeamModal}
                        >
                          <UserPlus size={12} /> New Invitation
                        </button>
                      </div>

                      {teamWorkspace.invitations.length === 0 ? (
                        <div className="inline-note">
                          No staff invitations issued for this showroom yet.
                        </div>
                      ) : (
                        <div style={{ display: "grid", gap: 10 }}>
                          {teamWorkspace.invitations.map((inv) => {
                            const invBusy = busyInvitationId === inv.id;
                            const isPending = inv.status === "PENDING";
                            return (
                              <div
                                key={inv.id}
                                style={{
                                  border: "1px solid var(--line)",
                                  borderRadius: "var(--radius)",
                                  background: "var(--paper-2)",
                                  padding: "12px 14px",
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  flexWrap: "wrap",
                                  gap: 12,
                                }}
                              >
                                <div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                    <strong style={{ fontSize: 13.5 }}>{inv.invitedEmail}</strong>
                                    <span className="badge badge--info">{inv.role}</span>
                                    <StatusBadge status={inv.status} />
                                    <span
                                      className={`badge badge--${
                                        inv.deliveryStatus === "sent"
                                          ? "success"
                                          : inv.deliveryStatus === "failed"
                                          ? "danger"
                                          : "warning"
                                      }`}
                                    >
                                      Email: {inv.deliveryStatus}
                                    </span>
                                  </div>
                                  <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>
                                    Issued {niceDate(inv.createdAt)} ·{" "}
                                    {isPending
                                      ? `Expires ${niceDate(inv.expiresAt)}`
                                      : inv.acceptedAt
                                      ? `Accepted ${niceDate(inv.acceptedAt)}`
                                      : inv.revokedAt
                                      ? `Cancelled ${niceDate(inv.revokedAt)}`
                                      : `Expired ${niceDate(inv.expiresAt)}`}
                                  </div>
                                </div>

                                {isPending && (
                                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                    <button
                                      type="button"
                                      className="button button--light button--sm"
                                      disabled={invBusy}
                                      onClick={() => void handleResendTeamInvitation(inv)}
                                    >
                                      <RefreshCw size={12} /> {invBusy ? "Working..." : "Resend"}
                                    </button>
                                    <button
                                      type="button"
                                      className="button button--danger button--sm"
                                      disabled={invBusy}
                                      onClick={() => void handleCancelTeamInvitation(inv)}
                                    >
                                      <X size={12} /> Cancel Invite
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION: SHOWROOM SUBSCRIPTION & MONETISATION */}
        {effectiveSection === "subscription" && (
          <div className="panel" style={{ padding: "24px" }}>
            <SellerSubscriptionPanel
              shopId={activeShopId}
              isOwner={Boolean(isOwner)}
            />
          </div>
        )}

        {/* SECTION: SHOWROOM BUSINESS ANALYTICS & BI */}
        {effectiveSection === "analytics" && (
          <div className="panel" style={{ padding: "24px" }}>
            <SellerAnalyticsPanel
              shopId={activeShopId}
              isOwner={Boolean(isOwner)}
            />
          </div>
        )}

        {/* SECTION 6: SHOWROOM PROFILE, BRANDING MEDIA & OPERATING HOURS */}
        {effectiveSection === "profile" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Showroom Profile, Branding &amp; Operating Hours</h2>
                <p>
                  Configure your public storefront identity, logo &amp; hero banner, customer service desk,
                  and structured 7-day weekly opening hours.
                </p>
              </div>
              {shop && shop.sellingStatus === "active" && (
                <Link href={`/shops/${shop.slug}`} className="button button--light button--sm">
                  <Eye size={13} /> Preview Public Profile
                </Link>
              )}
            </div>

            <div className="panel-body">
              {/* System-Controlled Status, Account vs Storefront Identity & Preserved Slug */}
              {shop && (
                <div
                  style={{
                    background: "var(--paper-2)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: "12px 14px",
                    marginBottom: 18,
                    display: "grid",
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <div>
                      <strong>Public Storefront URL Slug:</strong>{" "}
                      <code>/shops/{shop.slug}</code>
                      <span style={{ color: "var(--muted)", marginLeft: 8 }}>
                        (Fixed during profile edits; verification &amp; selling states are system-governed)
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <StatusBadge status={shop.verificationStatus} />
                      <StatusBadge status={`selling: ${shop.sellingStatus}`} />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap", color: "var(--muted)" }}>
                    <span>
                      Owner / Rep: <strong style={{ color: "var(--ink)" }}>{shop.ownerRepName || user.displayName}</strong>
                    </span>
                    <span>
                      Your Account: <strong style={{ color: "var(--ink)" }}>{user.email || user.displayName}</strong>{" "}
                      ({shop.actorMembershipRole || activeMembership?.role || "member"} · Account:{" "}
                      {user.accountStatus || "active"})
                    </span>
                  </div>
                </div>
              )}

              {profileBannerError && (
                <div
                  role="alert"
                  style={{
                    background: "var(--red-soft)",
                    border: "1px solid var(--red)",
                    color: "var(--red)",
                    borderRadius: "var(--radius)",
                    padding: "11px 14px",
                    fontSize: 12.5,
                    marginBottom: 16,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>{profileBannerError}</span>
                </div>
              )}

              {profileBannerSuccess && (
                <div
                  role="status"
                  style={{
                    background: "var(--green-soft)",
                    border: "1px solid var(--green)",
                    color: "var(--green)",
                    borderRadius: "var(--radius)",
                    padding: "11px 14px",
                    fontSize: 12.5,
                    marginBottom: 16,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                  <span>{profileBannerSuccess}</span>
                </div>
              )}

              {/* Storefront Visual Branding Assets */}
              <div
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: 16,
                  marginBottom: 22,
                  background: "var(--paper-2)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: 8,
                    marginBottom: 14,
                  }}
                >
                  <div>
                    <h3 style={{ fontSize: 16, margin: 0 }}>Storefront Visual Branding</h3>
                    <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>
                      Accepted formats: JPEG, PNG, WebP strictly under 5 MB. Interactive crop precedes upload to{" "}
                      <code>public-jewellery-media</code>.
                    </p>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: 16,
                  }}
                >
                  {/* Showroom Logo (1:1) */}
                  <div
                    style={{
                      background: "var(--paper)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      <div
                        style={{
                          width: 72,
                          height: 72,
                          borderRadius: "var(--radius)",
                          border: "1px solid var(--line)",
                          background: "var(--paper-2)",
                          display: "grid",
                          placeItems: "center",
                          overflow: "hidden",
                          flexShrink: 0,
                          fontFamily: "var(--font-serif)",
                          fontSize: 22,
                          fontWeight: 700,
                          color: "var(--gold-dark)",
                        }}
                      >
                        {shop?.logoUrl ? (
                          <img
                            src={shop.logoUrl}
                            alt={`${shop.displayName} logo`}
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        ) : (
                          getShopMonogram(shop?.displayName || profileForm.displayName || "AU")
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: 13, display: "block" }}>Showroom Logo (1:1)</strong>
                        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                          {shop?.logoUrl
                            ? "Custom logo active on storefront cards & header."
                            : "Default monogram badge active until logo is uploaded."}
                        </span>
                      </div>
                    </div>

                    <input
                      ref={logoFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      style={{ display: "none" }}
                      onChange={(e) => void handleSelectBrandingFile("logo", e)}
                    />

                    {canEditProfile && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="button button--gold button--sm"
                          disabled={uploadingMediaKind !== null || savingProfile}
                          onClick={() => logoFileInputRef.current?.click()}
                        >
                          <Crop size={12} />{" "}
                          {uploadingMediaKind === "logo"
                            ? "Uploading..."
                            : shop?.logoUrl
                            ? "Replace & Crop Logo"
                            : "Upload & Crop Logo"}
                        </button>
                        {shop?.logoUrl && (
                          <button
                            type="button"
                            className="button button--danger button--sm"
                            disabled={uploadingMediaKind !== null || savingProfile}
                            onClick={() => void handleRemoveBrandingMedia("logo")}
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Hero / Banner Image (5:2) */}
                  <div
                    style={{
                      background: "var(--paper)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                    }}
                  >
                    <div
                      style={{
                        width: "100%",
                        aspectRatio: "5 / 2",
                        borderRadius: "var(--radius)",
                        border: "1px solid var(--line)",
                        background: "#2e281e",
                        overflow: "hidden",
                        position: "relative",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      {shop?.bannerUrl ? (
                        <img
                          src={shop.bannerUrl}
                          alt={`${shop.displayName} banner`}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <span style={{ color: "#e8dcc4", fontSize: 12, fontWeight: 600 }}>
                          Default Showcase Cover Active (Upload 5:2 Banner)
                        </span>
                      )}
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <strong style={{ fontSize: 13, display: "block" }}>Hero / Banner Image (5:2)</strong>
                        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                          Widescreen showroom header at 1500 × 600 px.
                        </span>
                      </div>

                      {canEditProfile && (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="button button--gold button--sm"
                            disabled={uploadingMediaKind !== null || savingProfile}
                            onClick={() => bannerFileInputRef.current?.click()}
                          >
                            <Crop size={12} />{" "}
                            {uploadingMediaKind === "banner"
                              ? "Uploading..."
                              : shop?.bannerUrl
                              ? "Replace & Crop Banner"
                              : "Upload & Crop Banner"}
                          </button>
                          {shop?.bannerUrl && (
                            <button
                              type="button"
                              className="button button--danger button--sm"
                              disabled={uploadingMediaKind !== null || savingProfile}
                              onClick={() => void handleRemoveBrandingMedia("banner")}
                            >
                              <Trash2 size={12} /> Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <input
                      ref={bannerFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      style={{ display: "none" }}
                      onChange={(e) => void handleSelectBrandingFile("banner", e)}
                    />
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} noValidate>
                <div className="form-grid">
                  <div className="form-field">
                    <label htmlFor="sp-displayName">Shop Display Name *</label>
                    <input
                      id="sp-displayName"
                      required
                      maxLength={120}
                      disabled={!canEditProfile || savingProfile}
                      value={profileForm.displayName}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, displayName: e.target.value });
                        clearProfileFieldError("displayName");
                      }}
                    />
                    {profileFieldErrors.displayName && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.displayName}</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="sp-legalName">Registered Entity / Trade Name (Optional)</label>
                    <input
                      id="sp-legalName"
                      maxLength={200}
                      disabled={!canEditProfile || savingProfile}
                      value={profileForm.legalName}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, legalName: e.target.value });
                        clearProfileFieldError("legalName");
                      }}
                    />
                    {profileFieldErrors.legalName && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.legalName}</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="sp-phone">Customer Service Phone</label>
                    <input
                      id="sp-phone"
                      type="tel"
                      disabled={!canEditProfile || savingProfile}
                      placeholder="e.g. +91 98220 11223"
                      value={profileForm.contactPhone}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, contactPhone: e.target.value });
                        clearProfileFieldError("contactPhone");
                      }}
                    />
                    {profileFieldErrors.contactPhone && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.contactPhone}</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="sp-email">Customer Service Email</label>
                    <input
                      id="sp-email"
                      type="email"
                      disabled={!canEditProfile || savingProfile}
                      placeholder="care@yourshowroom.in"
                      value={profileForm.contactEmail}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, contactEmail: e.target.value });
                        clearProfileFieldError("contactEmail");
                      }}
                    />
                    {profileFieldErrors.contactEmail && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.contactEmail}</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="sp-locality">Locality / Market District</label>
                    <input
                      id="sp-locality"
                      maxLength={100}
                      disabled={!canEditProfile || savingProfile}
                      placeholder="e.g. Dharampeth, Sarafa Bazaar"
                      value={profileForm.locality}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, locality: e.target.value });
                        clearProfileFieldError("locality");
                      }}
                    />
                    {profileFieldErrors.locality && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.locality}</span>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="sp-website">Website URL (Optional)</label>
                    <input
                      id="sp-website"
                      type="url"
                      disabled={!canEditProfile || savingProfile}
                      placeholder="https://yourshowroom.com"
                      value={profileForm.website}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, website: e.target.value });
                        clearProfileFieldError("website");
                      }}
                    />
                    {profileFieldErrors.website && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.website}</span>
                    )}
                  </div>

                  <div className="form-field form-field--full">
                    <label htmlFor="sp-address">Full Showroom Address</label>
                    <input
                      id="sp-address"
                      maxLength={500}
                      disabled={!canEditProfile || savingProfile}
                      value={profileForm.address}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, address: e.target.value });
                        clearProfileFieldError("address");
                      }}
                    />
                    {profileFieldErrors.address && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.address}</span>
                    )}
                  </div>

                  <div className="form-field form-field--full">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <label htmlFor="sp-description">Brand Biography / About Description</label>
                      <span style={{ fontSize: 11, color: "var(--muted)" }}>
                        {profileForm.description.length} / 3000 chars
                      </span>
                    </div>
                    <textarea
                      id="sp-description"
                      rows={4}
                      maxLength={3000}
                      disabled={!canEditProfile || savingProfile}
                      placeholder="Share your showroom's heritage, hallmarking standards, bridal specialization, and artisanal lineage..."
                      value={profileForm.description}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, description: e.target.value });
                        clearProfileFieldError("description");
                      }}
                    />
                    {profileFieldErrors.description && (
                      <span style={{ fontSize: 11, color: "var(--red)" }}>{profileFieldErrors.description}</span>
                    )}
                  </div>
                </div>

                {/* Structured Weekly Operating Hours */}
                <div
                  style={{
                    marginTop: 22,
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      padding: "12px 16px",
                      background: "var(--paper-2)",
                      borderBottom: "1px solid var(--line)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 13.5, display: "block" }}>
                        Weekly Operating Hours (Monday – Sunday)
                      </strong>
                      <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                        All 7 days use 24-hour HH:mm times. Mark weekly holidays as Closed.
                      </span>
                    </div>
                    {canEditProfile && (
                      <button
                        type="button"
                        className="button button--light button--sm"
                        disabled={savingProfile}
                        onClick={handleCopyMondayToWeekdays}
                      >
                        Copy Monday to Tue–Sat
                      </button>
                    )}
                  </div>

                  {profileFieldErrors.operatingHours && (
                    <div
                      style={{
                        padding: "8px 16px",
                        background: "var(--red-soft)",
                        color: "var(--red)",
                        fontSize: 11.5,
                      }}
                    >
                      {profileFieldErrors.operatingHours}
                    </div>
                  )}

                  <div style={{ display: "grid" }}>
                    {hoursForm.map((entry, idx) => {
                      const dayErr =
                        profileFieldErrors[`operatingHours.${idx}.closeTime`] ||
                        profileFieldErrors[`operatingHours.${idx}.openTime`] ||
                        profileFieldErrors[`operatingHours.${idx}.dayOfWeek`];

                      return (
                        <div
                          key={entry.dayOfWeek}
                          style={{
                            padding: "10px 16px",
                            borderBottom: idx < hoursForm.length - 1 ? "1px solid var(--line)" : "none",
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                            background: entry.isOpen ? "var(--paper)" : "var(--paper-2)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              flexWrap: "wrap",
                              gap: 12,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 185 }}>
                              <span style={{ width: 92, fontWeight: 700, fontSize: 13 }}>
                                {entry.label}
                              </span>
                              <label
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  fontSize: 12,
                                  cursor: canEditProfile ? "pointer" : "default",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={entry.isOpen}
                                  disabled={!canEditProfile || savingProfile}
                                  onChange={(e) => handleDayToggleOpen(idx, e.target.checked)}
                                />
                                <span>{entry.isOpen ? "Open" : "Closed"}</span>
                              </label>
                            </div>

                            {entry.isOpen ? (
                              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                <input
                                  type="time"
                                  aria-label={`${entry.label} opening time`}
                                  disabled={!canEditProfile || savingProfile}
                                  value={entry.openTime ?? ""}
                                  onChange={(e) => handleDayTimeChange(idx, "openTime", e.target.value)}
                                  style={{
                                    border: "1px solid var(--line)",
                                    borderRadius: 6,
                                    padding: "6px 8px",
                                    fontSize: 12.5,
                                    background: "var(--paper)",
                                  }}
                                />
                                <span style={{ fontSize: 12, color: "var(--muted)" }}>to</span>
                                <input
                                  type="time"
                                  aria-label={`${entry.label} closing time`}
                                  disabled={!canEditProfile || savingProfile}
                                  value={entry.closeTime ?? ""}
                                  onChange={(e) => handleDayTimeChange(idx, "closeTime", e.target.value)}
                                  style={{
                                    border: "1px solid var(--line)",
                                    borderRadius: 6,
                                    padding: "6px 8px",
                                    fontSize: 12.5,
                                    background: "var(--paper)",
                                  }}
                                />
                                <span style={{ fontSize: 11.5, color: "var(--muted)", marginLeft: 4 }}>
                                  ({formatOperatingHoursSummary(entry)})
                                </span>
                              </div>
                            ) : (
                              <span className="badge badge--warning" style={{ fontSize: 11 }}>
                                Closed All Day
                              </span>
                            )}
                          </div>

                          {dayErr && (
                            <span style={{ fontSize: 11, color: "var(--red)" }}>{dayErr}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="form-actions"
                  style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginTop: 20 }}
                >
                  {isOwner ? (
                    <Link
                      href={activeShopId ? `/seller/onboarding?shopId=${activeShopId}` : "/seller/onboarding"}
                      className="button button--light button--sm"
                    >
                      <ShieldCheck size={13} /> Manage Private GSTIN / PAN / BIS &amp; KYC Documents
                    </Link>
                  ) : (
                    <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                      KYC &amp; compliance vault access requires Owner permissions.
                    </span>
                  )}

                  {canEditProfile && (
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="button button--quiet"
                        disabled={savingProfile || uploadingMediaKind !== null}
                        onClick={handleCancelProfile}
                      >
                        <RotateCcw size={14} /> Cancel
                      </button>
                      <button
                        type="submit"
                        className="button button--gold"
                        disabled={savingProfile || uploadingMediaKind !== null}
                      >
                        <Save size={14} /> {savingProfile ? "Saving Profile..." : "Save Showroom Profile"}
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}
      </section>

      {/* MODAL: CREATE / EDIT PRODUCT (Hierarchical Taxonomy & Typed Jewellery Attributes) */}
      <SellerProductModal
        open={productModalOpen}
        activeShopId={activeShopId}
        categories={categories}
        initialTaxonomyTree={initialTaxonomyTree}
        editingProduct={editingProduct}
        defaultStatus={shop?.sellingStatus === "active" ? "active" : "draft"}
        canManagePricing={canManagePricing}
        shopDeliveryEnabled={Boolean(products.some((p) => p.shop?.deliveryEnabled))}
        onClose={() => setProductModalOpen(false)}
        onSaved={() => refreshProductsOnly()}
        showToast={showToast}
      />

      {/* MODAL: INVENTORY & BRANCH STOCK LEDGER */}
      <SellerInventoryModal
        open={Boolean(inventoryProductId)}
        productId={inventoryProductId}
        activeShopId={activeShopId}
        canUpdateInventory={canUpdateInventory}
        onClose={() => setInventoryProductId(null)}
        onUpdated={() => refreshProductsOnly()}
        showToast={showToast}
      />

      {/* MODAL: PRODUCT MEDIA GALLERY */}
      {mediaProduct && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMediaProductId(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="media-modal-title">
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Private Storage Gallery</div>
                <h2 id="media-modal-title">Photos · {mediaProduct.title}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setMediaProductId(null)}
                aria-label="Close gallery"
              >
                <X size={17} />
              </button>
            </div>

            {/* Existing Images */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10 }}>
                Attached Photos ({mediaProduct.images?.length ?? 0})
              </div>
              {!mediaProduct.images || mediaProduct.images.length === 0 ? (
                <div className="inline-note">
                  No photographs uploaded yet. Upload a JPEG, PNG, or WebP file below (max 5 MB).
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(155px, 1fr))", gap: 12 }}>
                  {mediaProduct.images.map((img, idx) => {
                    const totalImages = mediaProduct.images?.length ?? 0;
                    return (
                      <div
                        key={img.id}
                        style={{
                          border: img.isPrimary ? "2px solid var(--gold)" : "1px solid var(--line)",
                          borderRadius: "var(--radius)",
                          overflow: "hidden",
                          background: "var(--paper-2)",
                        }}
                      >
                        <img
                          src={img.storagePath}
                          alt={img.altText || mediaProduct.title}
                          style={{ width: "100%", height: 110, objectFit: "cover", display: "block" }}
                        />
                        <div style={{ padding: 8, display: "grid", gap: 6 }}>
                          {img.isPrimary ? (
                            <span className="badge badge--gold">
                              <Star size={10} /> Primary Photo
                            </span>
                          ) : canUpdateCatalogue ? (
                            <button
                              type="button"
                              className="button button--light button--sm"
                              disabled={uploadingImage}
                              onClick={() => void handleSetPrimaryImage(img.id)}
                            >
                              Set Primary
                            </button>
                          ) : null}
                          {canUpdateCatalogue && totalImages > 1 && (
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="button button--light button--sm"
                                style={{ flex: 1 }}
                                disabled={uploadingImage || idx === 0}
                                onClick={() => void handleMoveMediaImage(img.id, "up")}
                                title="Move earlier"
                              >
                                <ArrowUp size={11} />
                              </button>
                              <button
                                type="button"
                                className="button button--light button--sm"
                                style={{ flex: 1 }}
                                disabled={uploadingImage || idx === totalImages - 1}
                                onClick={() => void handleMoveMediaImage(img.id, "down")}
                                title="Move later"
                              >
                                <ArrowDown size={11} />
                              </button>
                            </div>
                          )}
                          {canUpdateCatalogue && (
                            <button
                              type="button"
                              className="button button--danger button--sm"
                              disabled={uploadingImage}
                              onClick={() => void handleRemoveImage(img.id)}
                            >
                              <Trash2 size={11} /> Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {!canUpdateCatalogue ? (
              <div className="inline-note">
                Read-only gallery view. Uploading, reordering, or removing photos requires <code>catalogue.update</code>{" "}
                permission.
              </div>
            ) : (
              <>
                {/* Upload Photo File */}
                <form
                  onSubmit={handleFileUploadImage}
                  style={{
                    borderTop: "1px solid var(--line)",
                    paddingTop: 16,
                    marginBottom: 16,
                  }}
                >
                  <strong style={{ fontSize: 13, display: "block", marginBottom: 10 }}>
                    Upload Photograph to Private Vault (JPEG / PNG / WebP, max 5 MB)
                  </strong>
                  <div className="form-grid">
                    <div className="form-field form-field--full">
                      <label htmlFor="media-file-input">Image File *</label>
                      <input
                        ref={mediaFileInputRef}
                        id="media-file-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="media-alt-input">Alt Text (Optional)</label>
                      <input
                        id="media-alt-input"
                        maxLength={255}
                        placeholder={mediaProduct.title}
                        value={imageAltText}
                        onChange={(e) => setImageAltText(e.target.value)}
                      />
                    </div>
                    <div className="form-field" style={{ justifyContent: "flex-end" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", padding: "10px 0" }}>
                        <input
                          type="checkbox"
                          checked={imageIsPrimary}
                          onChange={(e) => setImageIsPrimary(e.target.checked)}
                          style={{ width: "auto" }}
                        />
                        Make Primary Photo
                      </label>
                    </div>
                  </div>
                  <div className="form-actions" style={{ marginTop: 12 }}>
                    <button type="submit" className="button button--gold button--sm" disabled={uploadingImage}>
                      <Upload size={13} /> {uploadingImage ? "Uploading..." : "Upload File"}
                    </button>
                  </div>
                </form>

                {/* Attach Existing / External Reference */}
                <form onSubmit={handleAttachExternalUrl} style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
                  <strong style={{ fontSize: 12.5, display: "block", marginBottom: 8 }}>
                    Or Attach Authorized Image Path / URL
                  </strong>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      placeholder="https://... or /api/media/..."
                      value={externalImageUrl}
                      onChange={(e) => setExternalImageUrl(e.target.value)}
                      style={{
                        flex: 1,
                        background: "var(--paper)",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--radius)",
                        padding: "8px 10px",
                        fontSize: 12.5,
                      }}
                    />
                    <button type="submit" className="button button--light button--sm" disabled={uploadingImage}>
                      Attach
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Product Showcase Videos (Private Vault & HTTPS Links) */}
            {(() => {
              const rawVideos = Array.isArray(mediaProduct.metadata?.showcaseVideos)
                ? (mediaProduct.metadata.showcaseVideos as SerializedProductVideo[])
                : [];
              return (
                <div style={{ borderTop: "1px solid var(--line)", marginTop: 18, paddingTop: 16 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>
                    <Video size={14} color="var(--gold-dark)" />
                    Showcase Videos ({rawVideos.length})
                  </div>
                  {rawVideos.length === 0 ? (
                    <div className="inline-note" style={{ marginBottom: 12 }}>
                      No showcase videos attached. Upload an MP4, WebM, or MOV reel (max 25 MB) or link an HTTPS stream below.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                      {rawVideos.map((vid) => (
                        <div
                          key={vid.id}
                          style={{
                            border: "1px solid var(--line)",
                            borderRadius: "var(--radius)",
                            padding: 10,
                            background: "var(--paper-2)",
                            display: "grid",
                            gap: 8,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <strong style={{ fontSize: 12 }}>{vid.title}</strong>
                            {canUpdateCatalogue && (
                              <button
                                type="button"
                                className="button button--danger button--sm"
                                disabled={uploadingVideo}
                                onClick={() => void handleRemoveProductVideo(vid.id)}
                              >
                                <Trash2 size={11} /> Remove
                              </button>
                            )}
                          </div>
                          <video
                            src={vid.storagePath}
                            controls
                            preload="metadata"
                            style={{ width: "100%", maxHeight: 200, borderRadius: 6, background: "#000" }}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {canUpdateCatalogue && (
                    <>
                      <form onSubmit={handleUploadProductVideo} style={{ display: "grid", gap: 8, marginBottom: 12 }}>
                        <label htmlFor="media-video-file" style={{ fontSize: 12, fontWeight: 700 }}>
                          Upload Showcase Video (MP4 / WebM / MOV, max 25 MB)
                        </label>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <input
                            ref={videoFileInputRef}
                            id="media-video-file"
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime"
                          />
                          <input
                            type="text"
                            placeholder="Optional clip title"
                            maxLength={120}
                            value={videoTitleInput}
                            onChange={(e) => setVideoTitleInput(e.target.value)}
                            style={{
                              flex: 1,
                              minWidth: 160,
                              background: "var(--paper)",
                              border: "1px solid var(--line)",
                              borderRadius: "var(--radius)",
                              padding: "7px 10px",
                              fontSize: 12,
                            }}
                          />
                          <button type="submit" className="button button--gold button--sm" disabled={uploadingVideo}>
                            <Upload size={13} /> {uploadingVideo ? "Uploading..." : "Upload Video"}
                          </button>
                        </div>
                      </form>

                      <form onSubmit={handleAttachProductVideoUrl} style={{ display: "flex", gap: 8 }}>
                        <input
                          type="text"
                          placeholder="https://... or authorized /api/media/...mp4"
                          value={videoUrlInput}
                          onChange={(e) => setVideoUrlInput(e.target.value)}
                          style={{
                            flex: 1,
                            background: "var(--paper)",
                            border: "1px solid var(--line)",
                            borderRadius: "var(--radius)",
                            padding: "8px 10px",
                            fontSize: 12.5,
                          }}
                        />
                        <button type="submit" className="button button--light button--sm" disabled={uploadingVideo}>
                          Attach Video
                        </button>
                      </form>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL: ENQUIRY WORKSPACE (BRIEF, ASSIGNEE, INTERNAL NOTES, REPLY & REPORT) */}
      {activeEnquiry && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveEnquiry(null);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="enq-modal-title"
            style={{ width: "min(780px, 100%)" }}
          >
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">
                  Customer Enquiry Workspace · {activeEnquiry.referenceNumber} (v{activeEnquiry.version})
                </div>
                <h2 id="enq-modal-title">{activeEnquiry.customerName}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setActiveEnquiry(null)}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>

            <div style={{ display: "grid", gap: 16 }}>
              {/* Brief & Custom Specs */}
              <div
                style={{
                  background: "var(--paper-2)",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--line)",
                  padding: "12px 14px",
                  fontSize: 12.5,
                  display: "grid",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <strong>Item / Scope:</strong>{" "}
                    {activeEnquiry.product?.title ||
                      activeEnquiry.customRequest?.jewelleryType ||
                      "General Custom Design Request"}
                  </div>
                  <StatusBadge status={activeEnquiry.status} />
                </div>
                <div>
                  <strong>Customer Contact:</strong> {activeEnquiry.customerEmail}
                  {activeEnquiry.customerPhone ? ` · ${activeEnquiry.customerPhone}` : ""}
                </div>
                <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{activeEnquiry.message}</p>

                {activeEnquiry.customRequest && (
                  <div
                    style={{
                      marginTop: 8,
                      paddingTop: 8,
                      borderTop: "1px solid var(--line)",
                      display: "grid",
                      gap: 4,
                    }}
                  >
                    <div style={{ fontWeight: 700, color: "var(--gold-dark)" }}>
                      Custom Jewellery Request {activeEnquiry.customRequest.referenceNumber}
                      {activeEnquiry.customRequest.isPartial ? " (Exploratory Partial Brief)" : ""}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      {[
                        activeEnquiry.customRequest.categoryName,
                        activeEnquiry.customRequest.subcategoryName,
                        activeEnquiry.customRequest.productTypeName,
                        activeEnquiry.customRequest.metalPreference,
                        activeEnquiry.customRequest.purityPreference,
                        activeEnquiry.customRequest.stonePreference,
                        activeEnquiry.customRequest.approxWeightGrams
                          ? `~${activeEnquiry.customRequest.approxWeightGrams}g`
                          : null,
                        activeEnquiry.customRequest.budgetLabel,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    <p style={{ margin: "2px 0 0", fontSize: 12, whiteSpace: "pre-wrap" }}>
                      {activeEnquiry.customRequest.designDescription}
                    </p>
                    {activeEnquiry.customRequest.attachments.length > 0 && (
                      <div style={{ marginTop: 6 }}>
                        <strong style={{ fontSize: 11.5, display: "block", marginBottom: 6 }}>
                          Customer Reference Images ({activeEnquiry.customRequest.attachments.length}):
                        </strong>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {activeEnquiry.customRequest.attachments.map((att) => (
                            <a
                              key={att.id}
                              href={att.retrievalPath}
                              target="_blank"
                              rel="noreferrer"
                              title={att.originalFileName}
                              style={{
                                display: "block",
                                width: 78,
                                border: "1px solid var(--line)",
                                borderRadius: 6,
                                overflow: "hidden",
                                background: "var(--paper)",
                              }}
                            >
                              <img
                                src={att.retrievalPath}
                                alt={att.caption || att.originalFileName}
                                style={{ width: "100%", height: 64, objectFit: "cover", display: "block" }}
                              />
                              <span
                                style={{
                                  display: "block",
                                  fontSize: 10,
                                  padding: "2px 4px",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {att.originalFileName}
                              </span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Assignee Control */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                }}
              >
                <div>
                  <strong style={{ fontSize: 12.5, display: "block" }}>
                    <UserCheck size={13} /> Showroom Assignee
                  </strong>
                  <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    Only active team members with enquiry or quotation permissions can be assigned.
                  </span>
                </div>
                {enquiryCapabilities.canAssignEnquiries ? (
                  <select
                    aria-label="Assign enquiry to team member"
                    className="select"
                    disabled={assigningEnquiry}
                    value={activeEnquiry.assignedMembershipId ?? ""}
                    onChange={(e) => void handleAssignEnquiryMember(activeEnquiry, e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {assignableMembers.map((m) => (
                      <option key={m.membershipId} value={m.membershipId}>
                        {m.displayName} ({m.role})
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="badge badge--info">
                    {activeEnquiry.assignedMember?.displayName || "Unassigned"}
                  </span>
                )}
              </div>

              {/* Customer-Facing Reply & Workflow Status */}
              {enquiryCapabilities.canManageEnquiries ? (
                <form
                  onSubmit={handleSaveEnquiryUpdate}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius)",
                    padding: "12px 14px",
                  }}
                >
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="enq-status">Enquiry Workflow Status *</label>
                      <select
                        id="enq-status"
                        value={enquiryNextStatus}
                        onChange={(e) => setEnquiryNextStatus(e.target.value as EnquiryWorkflowStatus)}
                      >
                        {ENQUIRY_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="enq-status-reason">Transition Note (Optional)</label>
                      <input
                        id="enq-status-reason"
                        maxLength={300}
                        placeholder="e.g. Reviewing gemstone clarity options"
                        value={enquiryStatusReason}
                        onChange={(e) => setEnquiryStatusReason(e.target.value)}
                      />
                    </div>
                    <div className="form-field form-field--full">
                      <label htmlFor="enq-reply">Customer-Visible Showroom Response</label>
                      <textarea
                        id="enq-reply"
                        rows={3}
                        placeholder="Share availability, craftsmanship timeline, or consultation guidance..."
                        value={enquiryResponseNote}
                        onChange={(e) => setEnquiryResponseNote(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="form-actions" style={{ marginTop: 10 }}>
                    {enquiryCapabilities.canManageQuotations && (
                      <button
                        type="button"
                        className="button button--light button--sm"
                        onClick={() => {
                          const target = activeEnquiry;
                          setActiveEnquiry(null);
                          openQuotationModal(target);
                        }}
                      >
                        <FileText size={13} /> Open Quotation Desk
                      </button>
                    )}
                    <button type="submit" className="button button--gold button--sm" disabled={savingEnquiry}>
                      <Save size={13} /> {savingEnquiry ? "Saving..." : "Save Customer Reply & Status"}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="inline-note">
                  Read-only enquiry view. Updating status or sending customer replies requires{" "}
                  <code>enquiries.manage</code> permission.
                </div>
              )}

              {/* Seller-Only Internal Notes (Strictly Hidden from Customer) */}
              <div
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: "var(--radius)",
                  padding: "12px 14px",
                  background: "var(--paper-2)",
                }}
              >
                <strong style={{ fontSize: 12.5, display: "block", marginBottom: 8 }}>
                  <Lock size={12} /> Private Showroom Internal Notes (Never shown to customer)
                </strong>
                {(activeEnquiry.internalNotes?.length ?? 0) === 0 ? (
                  <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 8px" }}>
                    No internal notes recorded yet.
                  </p>
                ) : (
                  <div style={{ display: "grid", gap: 6, marginBottom: 10, maxHeight: 150, overflowY: "auto" }}>
                    {activeEnquiry.internalNotes?.map((note) => (
                      <div
                        key={note.id}
                        style={{
                          padding: "6px 8px",
                          background: "var(--paper)",
                          border: "1px solid var(--line)",
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>
                          <strong>{note.authorName || "Team Member"}</strong> · {niceDate(note.createdAt)}
                        </div>
                        <div style={{ whiteSpace: "pre-wrap" }}>{note.noteBody}</div>
                      </div>
                    ))}
                  </div>
                )}
                {enquiryCapabilities.canManageEnquiries && (
                  <form onSubmit={handleAddInternalNote} style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      maxLength={2000}
                      placeholder="Add internal team note (margin thoughts, karigar timeline, etc.)..."
                      value={internalNoteInput}
                      onChange={(e) => setInternalNoteInput(e.target.value)}
                      style={{
                        flex: 1,
                        background: "var(--paper)",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--radius)",
                        padding: "7px 10px",
                        fontSize: 12.5,
                      }}
                    />
                    <button
                      type="submit"
                      className="button button--light button--sm"
                      disabled={savingInternalNote || !internalNoteInput.trim()}
                    >
                      {savingInternalNote ? "Adding..." : "Add Note"}
                    </button>
                  </form>
                )}
              </div>

              {/* Status Timeline */}
              {(activeEnquiry.statusHistory?.length ?? 0) > 0 && (
                <div>
                  <strong style={{ fontSize: 12, display: "block", marginBottom: 6 }}>
                    Status &amp; Assignment History
                  </strong>
                  <div style={{ display: "grid", gap: 4, maxHeight: 130, overflowY: "auto", fontSize: 11.5 }}>
                    {activeEnquiry.statusHistory?.map((h) => (
                      <div key={h.id} style={{ color: "var(--muted)" }}>
                        <strong>{niceDate(h.createdAt)}</strong> · {h.fromStatus || "new"} →{" "}
                        <code>{h.toStatus}</code> ({h.actorName || h.actorRole})
                        {h.reason ? ` — ${h.reason}` : ""}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Report Misuse / Problematic Interaction */}
              <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => setReportOpen((prev) => !prev)}
                >
                  <Flag size={12} /> {reportOpen ? "Hide Report Form" : "Report Customer / Interaction to Platform Governance"}
                </button>
                {reportOpen && (
                  <form onSubmit={handleSubmitEnquiryReport} style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    <div className="form-grid">
                      <div className="form-field">
                        <label htmlFor="seller-report-cat">Reason Category</label>
                        <select
                          id="seller-report-cat"
                          value={reportReasonCategory}
                          onChange={(e) =>
                            setReportReasonCategory(
                              e.target.value as "spam" | "abusive" | "misleading" | "fraud" | "other"
                            )
                          }
                        >
                          <option value="spam">Spam / Automated Solicitation</option>
                          <option value="abusive">Abusive Behaviour</option>
                          <option value="misleading">Misleading Requirements</option>
                          <option value="fraud">Suspected Fraud</option>
                          <option value="other">Other Concern</option>
                        </select>
                      </div>
                      <div className="form-field form-field--full">
                        <label htmlFor="seller-report-details">Details for Platform Governance Review *</label>
                        <textarea
                          id="seller-report-details"
                          required
                          minLength={5}
                          rows={2}
                          value={reportDetails}
                          onChange={(e) => setReportDetails(e.target.value)}
                          placeholder="Describe why this interaction should be reviewed..."
                        />
                      </div>
                    </div>
                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button type="submit" className="button button--danger button--sm" disabled={submittingReport}>
                        {submittingReport ? "Submitting..." : "Submit Governance Report"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRODUCT PRICING CONFIGURATION & BENCHMARK VIEW */}
      {pricingProduct && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPricingProduct(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="pricing-modal-title" style={{ width: "min(760px, 100%)" }}>
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Jeweller Pricing Engine</div>
                <h2 id="pricing-modal-title">Pricing Profile · {pricingProduct.title}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setPricingProduct(null)}
                aria-label="Close pricing modal"
              >
                <X size={17} />
              </button>
            </div>

            {pricingLoading ? (
              <LoadingState message="Loading product pricing configuration..." />
            ) : (
              <>
                {pricingWorkspace?.profile && (
                  <div
                    style={{
                      background: "var(--paper-2)",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: "12px 14px",
                      marginBottom: 16,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--muted)" }}>
                        Active Storefront Snapshot ({pricingWorkspace.profile.pricingMode})
                      </div>
                      <strong style={{ fontSize: 18 }}>
                        {pricingWorkspace.profile.publicSummary?.displayPriceLabel || "Quote Only"}
                      </strong>
                      {pricingWorkspace.profile.pricingMode === "manual_fixed" &&
                        pricingWorkspace.profile.calculatedDynamicTotal && (
                          <div style={{ fontSize: 11.5, color: "var(--gold-dark)", marginTop: 2 }}>
                            Private Seller Benchmark Reference (never shown publicly):{" "}
                            <strong>
                              {formatInrAmount(
                                pricingWorkspace.profile.calculatedDynamicTotal,
                                pricingWorkspace.profile.currency
                              )}
                            </strong>
                          </div>
                        )}
                    </div>
                    <button
                      type="button"
                      className="button button--light button--sm"
                      disabled={recalculatingPrice}
                      onClick={() => void handleRecalculatePrice()}
                    >
                      <RefreshCw size={12} /> {recalculatingPrice ? "Recalculating..." : "Recalculate Now"}
                    </button>
                  </div>
                )}

                <form onSubmit={handleSavePricing}>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor="pr-mode">Pricing Mode *</label>
                      <select
                        id="pr-mode"
                        value={pricingForm.pricingMode}
                        onChange={(e) => setPricingForm({ ...pricingForm, pricingMode: e.target.value as PricingMode })}
                      >
                        <option value="dynamic_metal">Dynamic Metal Rate-Linked</option>
                        <option value="manual_fixed">Manual Fixed Selling Price (Seller Override)</option>
                        <option value="quote_only">Quote Only (Hide Price)</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-metal">Primary Material / Metal *</label>
                      <select
                        id="pr-metal"
                        value={pricingForm.metalType}
                        onChange={(e) => setPricingForm({ ...pricingForm, metalType: e.target.value as ProductMetalType })}
                      >
                        <option value="gold">Gold</option>
                        <option value="silver">Silver</option>
                        <option value="platinum">Platinum</option>
                        <option value="diamond">Diamond / Solitaire</option>
                        <option value="gemstone">Gemstone</option>
                        <option value="fashion">Fashion Jewellery</option>
                        <option value="other">Other</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-purity">Purity Code (e.g. 916, 750, 999, 585)</label>
                      <input
                        id="pr-purity"
                        placeholder="916"
                        value={pricingForm.purityCode}
                        onChange={(e) => setPricingForm({ ...pricingForm, purityCode: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-finish">Visual Finish Note (e.g. Rose Gold Polish — never changes purity)</label>
                      <input
                        id="pr-finish"
                        placeholder="e.g. Rose Gold Finish / Antique Matte"
                        value={pricingForm.metalFinishNote}
                        onChange={(e) => setPricingForm({ ...pricingForm, metalFinishNote: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-net">Net Metal Weight in grams (excludes stones/diamonds)</label>
                      <input
                        id="pr-net"
                        type="number"
                        step="0.001"
                        min="0.001"
                        placeholder="e.g. 24.500"
                        value={pricingForm.netMetalWeight}
                        onChange={(e) => setPricingForm({ ...pricingForm, netMetalWeight: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-rate-pref">Rate Session Preference</label>
                      <select
                        id="pr-rate-pref"
                        value={pricingForm.preferredRateType}
                        onChange={(e) =>
                          setPricingForm({ ...pricingForm, preferredRateType: e.target.value as PreferredRateType })
                        }
                      >
                        <option value="PLATFORM_DEFAULT">Platform Policy Default</option>
                        <option value="AM">Morning Session (AM)</option>
                        <option value="PM">Evening Session (PM)</option>
                        <option value="SPOT">Spot / Manual Reference</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-mc-type">Making Charge Rule</label>
                      <select
                        id="pr-mc-type"
                        value={pricingForm.makingChargeType}
                        onChange={(e) =>
                          setPricingForm({ ...pricingForm, makingChargeType: e.target.value as MakingChargeType })
                        }
                      >
                        <option value="percentage">% of Metal Value</option>
                        <option value="per_gram">₹ per gram</option>
                        <option value="flat">Flat ₹ Amount</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-mc-val">Making Charge Value</label>
                      <input
                        id="pr-mc-val"
                        type="number"
                        step="0.01"
                        min="0"
                        value={pricingForm.makingChargeValue}
                        onChange={(e) => setPricingForm({ ...pricingForm, makingChargeValue: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-w-type">Wastage Rule (Subject to Platform Policy)</label>
                      <select
                        id="pr-w-type"
                        value={pricingForm.wastageType}
                        onChange={(e) =>
                          setPricingForm({ ...pricingForm, wastageType: e.target.value as WastageType })
                        }
                      >
                        <option value="none">None</option>
                        <option value="percentage">% of Metal Value</option>
                        <option value="per_gram">₹ per gram</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-w-val">Wastage Value</label>
                      <input
                        id="pr-w-val"
                        type="number"
                        step="0.01"
                        min="0"
                        value={pricingForm.wastageValue}
                        onChange={(e) => setPricingForm({ ...pricingForm, wastageValue: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-stone">Diamond / Gemstone Value (₹)</label>
                      <input
                        id="pr-stone"
                        type="number"
                        step="0.01"
                        min="0"
                        value={pricingForm.stoneValue}
                        onChange={(e) => setPricingForm({ ...pricingForm, stoneValue: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-other">Other Charges (₹, e.g. Hallmarking)</label>
                      <input
                        id="pr-other"
                        type="number"
                        step="0.01"
                        min="0"
                        value={pricingForm.otherCharges}
                        onChange={(e) => setPricingForm({ ...pricingForm, otherCharges: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-other-lbl">Other Charges Label</label>
                      <input
                        id="pr-other-lbl"
                        placeholder="e.g. BIS HUID & Setting Charges"
                        value={pricingForm.otherChargesLabel}
                        onChange={(e) => setPricingForm({ ...pricingForm, otherChargesLabel: e.target.value })}
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="pr-premium">Showroom Per-Gram Adjustment (₹/g)</label>
                      <input
                        id="pr-premium"
                        type="number"
                        step="0.01"
                        value={pricingForm.localPremiumPerGram}
                        onChange={(e) => setPricingForm({ ...pricingForm, localPremiumPerGram: e.target.value })}
                      />
                    </div>

                    {pricingForm.pricingMode === "manual_fixed" && (
                      <>
                        <div className="form-field">
                          <label htmlFor="pr-manual-price">Manual Fixed Selling Price (₹) *</label>
                          <input
                            id="pr-manual-price"
                            type="number"
                            step="0.01"
                            min="1"
                            required
                            value={pricingForm.manualSellingPrice}
                            onChange={(e) => setPricingForm({ ...pricingForm, manualSellingPrice: e.target.value })}
                          />
                        </div>
                        <div className="form-field">
                          <label htmlFor="pr-manual-reason">Manual Price Audit Reason *</label>
                          <input
                            id="pr-manual-reason"
                            required
                            minLength={3}
                            placeholder="e.g. Antique flat-piece heirloom pricing"
                            value={pricingForm.manualOverrideReason}
                            onChange={(e) => setPricingForm({ ...pricingForm, manualOverrideReason: e.target.value })}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="form-actions">
                    <button type="button" className="button button--quiet" onClick={() => setPricingProduct(null)}>
                      Close
                    </button>
                    <button type="submit" className="button button--gold" disabled={savingPricing}>
                      <Save size={14} /> {savingPricing ? "Saving & Calculating..." : "Save Pricing & Snapshot"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL: FORMAL IMMUTABLE QUOTATION & VERSION HISTORY */}
      {quoteEnquiry && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuoteEnquiry(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="quote-modal-title" style={{ width: "min(780px, 100%)" }}>
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Immutable Versioned Quotation Desk</div>
                <h2 id="quote-modal-title">
                  {(quotationsByEnquiry.get(quoteEnquiry.id)?.length ?? 0) > 0
                    ? `Revise Quotation (New Version v${(quotationsByEnquiry.get(quoteEnquiry.id)?.[0]?.versionNumber ?? 0) + 1})`
                    : "Issue Formal Quotation (v1)"}{" "}
                  · {quoteEnquiry.customerName}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setQuoteEnquiry(null)}
                aria-label="Close quotation modal"
              >
                <X size={17} />
              </button>
            </div>

            {(quotationsByEnquiry.get(quoteEnquiry.id)?.length ?? 0) > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", color: "var(--muted)", marginBottom: 6 }}>
                  Quotation Version Ledger (Drafts are private; issued quotes are immutable)
                </div>
                <div style={{ display: "grid", gap: 8, maxHeight: 220, overflowY: "auto" }}>
                  {(quotationsByEnquiry.get(quoteEnquiry.id) ?? []).map((q) => (
                    <div
                      key={q.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 6,
                        background: q.status === "draft" ? "#fbf3df" : "var(--paper-2)",
                        border: q.status === "draft" ? "1px solid var(--gold)" : "1px solid var(--line)",
                        display: "grid",
                        gap: 6,
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <div>
                          <strong>
                            {q.quotationNumber} · v{q.versionNumber}
                          </strong>{" "}
                          <StatusBadge status={q.effectiveStatus} />
                          {q.status === "draft" && (
                            <span style={{ fontSize: 11, color: "var(--gold-dark)", marginLeft: 6 }}>
                              Seller-Only Draft (Hidden from customer)
                            </span>
                          )}
                          {q.adjustmentReason && (
                            <span style={{ color: "var(--muted)", marginLeft: 6 }}>({q.adjustmentReason})</span>
                          )}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <strong>{formatInrAmount(q.adjustedTotal, q.currency)}</strong>
                          {enquiryCapabilities.canManageQuotations && q.status === "draft" && (
                            <>
                              <button
                                type="button"
                                className="button button--light button--sm"
                                disabled={quoteBusyId === q.id}
                                onClick={() => openQuotationModal(quoteEnquiry, q)}
                              >
                                Edit Draft
                              </button>
                              <button
                                type="button"
                                className="button button--gold button--sm"
                                disabled={quoteBusyId === q.id}
                                onClick={() => void handleIssueDraftQuotation(q.id)}
                              >
                                {quoteBusyId === q.id ? "Issuing..." : "Issue Draft"}
                              </button>
                            </>
                          )}
                          {enquiryCapabilities.canManageQuotations &&
                            (q.status === "draft" || q.status === "issued" || q.status === "revision_requested") && (
                              <button
                                type="button"
                                className="button button--danger button--sm"
                                disabled={quoteBusyId === q.id}
                                onClick={() => void handleWithdrawQuotation(q)}
                              >
                                Withdraw
                              </button>
                            )}
                        </div>
                      </div>
                      {q.customerResponseMessage && (
                        <div style={{ fontSize: 11.5, color: "var(--ink)", background: "var(--paper)", padding: "4px 8px", borderRadius: 4 }}>
                          <strong>Customer Response:</strong> {q.customerResponseMessage}
                        </div>
                      )}
                      {q.proposedDesignDetails && (
                        <div style={{ fontSize: 11, color: "var(--muted)" }}>
                          <strong>Design Scope:</strong> {q.proposedDesignDetails}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {quoteError && (
              <div
                style={{
                  background: "var(--red-soft)",
                  border: "1px solid var(--red)",
                  color: "var(--red)",
                  borderRadius: 6,
                  padding: "10px 12px",
                  fontSize: 12.5,
                  marginBottom: 14,
                }}
              >
                {quoteError}
              </div>
            )}

            <form onSubmit={handleSubmitQuotation}>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="qt-mode">Quotation Basis *</label>
                  <select
                    id="qt-mode"
                    value={quoteForm.pricingMode}
                    onChange={(e) =>
                      setQuoteForm({
                        ...quoteForm,
                        pricingMode: e.target.value as "dynamic_metal" | "manual_fixed" | "custom_quote",
                      })
                    }
                  >
                    <option value="dynamic_metal">Dynamic Bullion Rate Lock</option>
                    <option value="manual_fixed">Manual Fixed Quotation Price</option>
                    <option value="custom_quote">Custom Bespoke Quote Breakdown</option>
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="qt-metal">Metal / Item Material *</label>
                  <select
                    id="qt-metal"
                    value={quoteForm.metalType}
                    onChange={(e) => setQuoteForm({ ...quoteForm, metalType: e.target.value as ProductMetalType })}
                  >
                    <option value="gold">Gold</option>
                    <option value="silver">Silver</option>
                    <option value="platinum">Platinum</option>
                    <option value="diamond">Diamond</option>
                    <option value="gemstone">Gemstone</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="qt-purity">Purity Code</label>
                  <input
                    id="qt-purity"
                    value={quoteForm.purityCode}
                    onChange={(e) => setQuoteForm({ ...quoteForm, purityCode: e.target.value })}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="qt-weight">Net Metal Weight (g)</label>
                  <input
                    id="qt-weight"
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={quoteForm.netMetalWeight}
                    onChange={(e) => setQuoteForm({ ...quoteForm, netMetalWeight: e.target.value })}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="qt-mc-type">Making Charge Type</label>
                  <select
                    id="qt-mc-type"
                    value={quoteForm.makingChargeType}
                    onChange={(e) => setQuoteForm({ ...quoteForm, makingChargeType: e.target.value as MakingChargeType })}
                  >
                    <option value="percentage">% of Metal</option>
                    <option value="per_gram">₹ / gram</option>
                    <option value="flat">Flat ₹</option>
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="qt-mc-val">Making Charge Value</label>
                  <input
                    id="qt-mc-val"
                    type="number"
                    step="0.01"
                    min="0"
                    value={quoteForm.makingChargeValue}
                    onChange={(e) => setQuoteForm({ ...quoteForm, makingChargeValue: e.target.value })}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="qt-stone">Stone / Diamond Value (₹)</label>
                  <input
                    id="qt-stone"
                    type="number"
                    step="0.01"
                    min="0"
                    value={quoteForm.stoneValue}
                    onChange={(e) => setQuoteForm({ ...quoteForm, stoneValue: e.target.value })}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="qt-other">Other Charges (₹)</label>
                  <input
                    id="qt-other"
                    type="number"
                    step="0.01"
                    min="0"
                    value={quoteForm.otherCharges}
                    onChange={(e) => setQuoteForm({ ...quoteForm, otherCharges: e.target.value })}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="qt-validity">Validity Window (Hours)</label>
                  <input
                    id="qt-validity"
                    type="number"
                    min="1"
                    max="720"
                    value={quoteForm.validityHours}
                    onChange={(e) => setQuoteForm({ ...quoteForm, validityHours: e.target.value })}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="qt-adj-total">
                    {quoteForm.pricingMode === "manual_fixed"
                      ? "Fixed Quoted Total (₹) *"
                      : "Optional Adjusted Final Total (₹)"}
                  </label>
                  <input
                    id="qt-adj-total"
                    type="number"
                    step="0.01"
                    min="1"
                    required={quoteForm.pricingMode === "manual_fixed"}
                    placeholder="Leave blank to use exact calculated total"
                    value={quoteForm.manualAdjustedTotal}
                    onChange={(e) => setQuoteForm({ ...quoteForm, manualAdjustedTotal: e.target.value })}
                  />
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="qt-adj-reason">Adjustment / Courtesy Discount Reason (Required if overriding total)</label>
                  <input
                    id="qt-adj-reason"
                    placeholder="e.g. Festival craftsmanship discount or agreed custom estimate"
                    value={quoteForm.adjustmentReason}
                    onChange={(e) => setQuoteForm({ ...quoteForm, adjustmentReason: e.target.value })}
                  />
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="qt-design-details">Proposed Craftsmanship / Design Details</label>
                  <textarea
                    id="qt-design-details"
                    rows={2}
                    placeholder="Outline finish specs, stone setting layout, customization dimensions, or hallmarked carat details..."
                    value={quoteForm.proposedDesignDetails}
                    onChange={(e) => setQuoteForm({ ...quoteForm, proposedDesignDetails: e.target.value })}
                  />
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="qt-notes">Showroom Terms &amp; Notes for Customer</label>
                  <textarea
                    id="qt-notes"
                    rows={2}
                    placeholder="Share delivery lead time, hallmarking guarantee, or appointment note..."
                    value={quoteForm.sellerNotes}
                    onChange={(e) => setQuoteForm({ ...quoteForm, sellerNotes: e.target.value })}
                  />
                </div>

                <div className="form-field form-field--full">
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={quoteForm.allowStaleRateOverride}
                      onChange={(e) => setQuoteForm({ ...quoteForm, allowStaleRateOverride: e.target.checked })}
                      style={{ width: "auto" }}
                    />
                    Explicitly acknowledge if underlying benchmark rate is marked Stale / Carry-Forward
                  </label>
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="button button--quiet" onClick={() => setQuoteEnquiry(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="button button--light"
                  disabled={savingDraftQuote || issuingQuote}
                  onClick={() => void handleSaveDraftQuotation()}
                >
                  <Save size={14} />{" "}
                  {savingDraftQuote
                    ? "Saving Draft..."
                    : editingDraftQuotationId
                    ? "Update Draft (Seller Only)"
                    : "Save Draft (Seller Only)"}
                </button>
                <button type="submit" className="button button--gold" disabled={issuingQuote || savingDraftQuote}>
                  <FileText size={14} />{" "}
                  {issuingQuote
                    ? "Locking Quotation..."
                    : editingDraftQuotationId
                    ? "Issue Immutable Draft"
                    : (quotationsByEnquiry.get(quoteEnquiry.id)?.filter((q) => q.status !== "draft").length ?? 0) > 0
                    ? "Issue Revised Quotation Version"
                    : "Issue Immutable Quotation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT PHYSICAL BRANCH */}
      {branchModalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingBranch) {
              setBranchModalOpen(false);
            }
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="branch-modal-title"
            style={{ width: "min(700px, 100%)" }}
          >
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">
                  {editingBranch ? "Update Branch & Counter" : "New Physical Showroom Location"}
                </div>
                <h2 id="branch-modal-title">
                  {editingBranch ? `Edit "${editingBranch.name}"` : "Add Physical Branch"}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                disabled={savingBranch}
                onClick={() => setBranchModalOpen(false)}
                aria-label="Close branch modal"
              >
                <X size={17} />
              </button>
            </div>

            {branchModalError && (
              <div
                role="alert"
                style={{
                  background: "var(--red-soft)",
                  border: "1px solid var(--red)",
                  color: "var(--red)",
                  borderRadius: "var(--radius)",
                  padding: "10px 12px",
                  fontSize: 12.5,
                  marginBottom: 14,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{branchModalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveBranch} noValidate>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="br-name">Branch Name *</label>
                  <input
                    id="br-name"
                    required
                    minLength={2}
                    maxLength={160}
                    disabled={savingBranch}
                    placeholder="e.g. Dharampeth Flagship Counter"
                    value={branchForm.name}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, name: e.target.value });
                      clearBranchFieldError("name");
                    }}
                  />
                  {branchFieldErrors.name && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.name}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-phone">Contact Phone *</label>
                  <input
                    id="br-phone"
                    type="tel"
                    required
                    disabled={savingBranch}
                    placeholder="e.g. +91 712 2554433"
                    value={branchForm.contactPhone}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, contactPhone: e.target.value });
                      clearBranchFieldError("contactPhone");
                    }}
                  />
                  {branchFieldErrors.contactPhone && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.contactPhone}</span>
                  )}
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="br-address">Street Address *</label>
                  <input
                    id="br-address"
                    required
                    minLength={4}
                    maxLength={500}
                    disabled={savingBranch}
                    placeholder="e.g. Plot 18, West High Court Road, Near Laxmi Bhavan Square"
                    value={branchForm.address}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, address: e.target.value });
                      clearBranchFieldError("address");
                    }}
                  />
                  {branchFieldErrors.address && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.address}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-locality">Locality / Market Area *</label>
                  <input
                    id="br-locality"
                    required
                    minLength={2}
                    maxLength={120}
                    disabled={savingBranch}
                    placeholder="e.g. Dharampeth / Itwari Sarafa"
                    value={branchForm.locality}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, locality: e.target.value });
                      clearBranchFieldError("locality");
                    }}
                  />
                  {branchFieldErrors.locality && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.locality}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-city">City *</label>
                  <input
                    id="br-city"
                    required
                    minLength={2}
                    maxLength={100}
                    disabled={savingBranch}
                    placeholder="Nagpur"
                    value={branchForm.city}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, city: e.target.value });
                      clearBranchFieldError("city");
                    }}
                  />
                  {branchFieldErrors.city && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.city}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-state">State *</label>
                  <input
                    id="br-state"
                    required
                    minLength={2}
                    maxLength={100}
                    disabled={savingBranch}
                    placeholder="Maharashtra"
                    value={branchForm.state}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, state: e.target.value });
                      clearBranchFieldError("state");
                    }}
                  />
                  {branchFieldErrors.state && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.state}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-pincode">6-Digit Indian PIN Code *</label>
                  <input
                    id="br-pincode"
                    required
                    maxLength={6}
                    inputMode="numeric"
                    disabled={savingBranch}
                    placeholder="e.g. 440010"
                    value={branchForm.pincode}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, pincode: e.target.value });
                      clearBranchFieldError("pincode");
                    }}
                  />
                  {branchFieldErrors.pincode && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.pincode}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-lat">GPS Latitude (Optional, -90 to 90)</label>
                  <input
                    id="br-lat"
                    type="number"
                    step="0.000001"
                    min="-90"
                    max="90"
                    disabled={savingBranch}
                    placeholder="e.g. 21.142420"
                    value={branchForm.latitude}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, latitude: e.target.value });
                      clearBranchFieldError("latitude");
                    }}
                  />
                  {branchFieldErrors.latitude && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.latitude}</span>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="br-lon">GPS Longitude (Optional, -180 to 180)</label>
                  <input
                    id="br-lon"
                    type="number"
                    step="0.000001"
                    min="-180"
                    max="180"
                    disabled={savingBranch}
                    placeholder="e.g. 79.059640"
                    value={branchForm.longitude}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, longitude: e.target.value });
                      clearBranchFieldError("longitude");
                    }}
                  />
                  {branchFieldErrors.longitude && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.longitude}</span>
                  )}
                </div>

                <div className="form-field form-field--full">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <label htmlFor="br-instructions">
                      Collection Counter Instructions (Informational Only · Optional)
                    </label>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>
                      {branchForm.collectionInstructions.length} / 1000 chars
                    </span>
                  </div>
                  <textarea
                    id="br-instructions"
                    rows={3}
                    maxLength={1000}
                    disabled={savingBranch}
                    placeholder="e.g. Ground floor Heritage Collection Desk near entrance. Carry photo ID and formal quotation reference."
                    value={branchForm.collectionInstructions}
                    onChange={(e) => {
                      setBranchForm({ ...branchForm, collectionInstructions: e.target.value });
                      clearBranchFieldError("collectionInstructions");
                    }}
                  />
                  {branchFieldErrors.collectionInstructions && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>
                      {branchFieldErrors.collectionInstructions}
                    </span>
                  )}
                </div>

                <div className="form-field form-field--full">
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      cursor:
                        editingBranch && editingBranch.status !== "active"
                          ? "not-allowed"
                          : "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      style={{ width: "auto" }}
                      disabled={
                        savingBranch ||
                        Boolean(editingBranch && editingBranch.status !== "active") ||
                        Boolean(
                          editingBranch?.isPrimary &&
                            branchEligibility.activeBranchCount <= 1
                        )
                      }
                      checked={branchForm.isPrimary}
                      onChange={(e) => {
                        setBranchForm({ ...branchForm, isPrimary: e.target.checked });
                        clearBranchFieldError("isPrimary");
                      }}
                    />
                    <span>
                      Designate as Primary Showroom Branch
                      {editingBranch && editingBranch.status !== "active"
                        ? " (Reactivate branch first to set as primary)"
                        : ""}
                    </span>
                  </label>
                  {branchFieldErrors.isPrimary && (
                    <span style={{ fontSize: 11, color: "var(--red)" }}>{branchFieldErrors.isPrimary}</span>
                  )}
                </div>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={savingBranch}
                  onClick={() => setBranchModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button--gold" disabled={savingBranch}>
                  <Save size={14} />{" "}
                  {savingBranch
                    ? "Saving Branch..."
                    : editingBranch
                    ? "Save Branch Changes"
                    : "Create Physical Branch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: INVITE TEAM MEMBER */}
      {inviteModalOpen && isOwner && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !sendingInvite) {
              setInviteModalOpen(false);
            }
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-team-modal-title"
            style={{ width: "min(520px, 100%)" }}
          >
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Showroom Access Control</div>
                <h2 id="invite-team-modal-title">Invite Team Member</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                disabled={sendingInvite}
                onClick={() => setInviteModalOpen(false)}
                aria-label="Close invite modal"
              >
                <X size={17} />
              </button>
            </div>

            {inviteFormError && (
              <div
                role="alert"
                style={{
                  background: "var(--red-soft)",
                  border: "1px solid var(--red)",
                  color: "var(--red)",
                  borderRadius: "var(--radius)",
                  padding: "10px 12px",
                  fontSize: 12.5,
                  marginBottom: 14,
                }}
              >
                {inviteFormError}
              </div>
            )}

            <form onSubmit={handleCreateTeamInvitation}>
              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="tm-invite-email">Invitee Email Address *</label>
                  <input
                    id="tm-invite-email"
                    type="email"
                    required
                    disabled={sendingInvite}
                    placeholder="colleague@example.com"
                    value={inviteEmailInput}
                    onChange={(e) => setInviteEmailInput(e.target.value)}
                  />
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="tm-invite-role">Assigned Showroom Role *</label>
                  <select
                    id="tm-invite-role"
                    disabled={sendingInvite}
                    value={inviteRoleInput}
                    onChange={(e) => setInviteRoleInput(e.target.value as "STAFF" | "MANAGER")}
                  >
                    <option value="STAFF">STAFF (Baseline Read Access)</option>
                    <option value="MANAGER">MANAGER (Operations Read Baseline + Explicit Grants)</option>
                  </select>
                  <span style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>
                    OWNER access cannot be invited. Under Open Decision 08, both MANAGER and STAFF start
                    strictly with fail-closed least-privilege defaults.
                  </span>
                </div>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={sendingInvite}
                  onClick={() => setInviteModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button--gold" disabled={sendingInvite}>
                  <UserPlus size={14} /> {sendingInvite ? "Creating Invitation..." : "Create Invitation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM TEAM MEMBER ACCESS REVOCATION */}
      {revokeConfirmMember && isOwner && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyMemberId) {
              setRevokeConfirmMember(null);
            }
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="revoke-member-modal-title"
            style={{ width: "min(480px, 100%)" }}
          >
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Immediate Security Revocation</div>
                <h2 id="revoke-member-modal-title">Revoke Showroom Access</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                disabled={Boolean(busyMemberId)}
                onClick={() => setRevokeConfirmMember(null)}
                aria-label="Close revocation confirmation"
              >
                <X size={17} />
              </button>
            </div>

            <p style={{ fontSize: 13, lineHeight: 1.55, margin: "0 0 14px" }}>
              Are you sure you want to immediately revoke{" "}
              <strong>{revokeConfirmMember.displayName}</strong> (
              {revokeConfirmMember.email || revokeConfirmMember.standardRole}) from{" "}
              <strong>{shop?.displayName || "this showroom"}</strong>? Their dashboard, Server
              Action, API route, and PostgreSQL RLS access to this showroom will end immediately.
              Any memberships they hold in other showrooms remain unaffected.
            </p>

            <form onSubmit={handleConfirmRevokeMember}>
              <div className="form-field" style={{ marginBottom: 16 }}>
                <label htmlFor="tm-revoke-reason">Audit Reason (Optional)</label>
                <input
                  id="tm-revoke-reason"
                  maxLength={500}
                  disabled={Boolean(busyMemberId)}
                  placeholder="e.g. Role ended or staff departure"
                  value={revokeReasonInput}
                  onChange={(e) => setRevokeReasonInput(e.target.value)}
                />
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={Boolean(busyMemberId)}
                  onClick={() => setRevokeConfirmMember(null)}
                >
                  Keep Access
                </button>
                <button
                  type="submit"
                  className="button button--danger"
                  disabled={Boolean(busyMemberId)}
                >
                  <UserMinus size={14} />{" "}
                  {busyMemberId ? "Revoking..." : "Confirm Immediate Revocation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: INTERACTIVE BRANDING IMAGE CROP */}
      <ImageCropModal
        isOpen={Boolean(cropModalState)}
        kind={cropModalState?.kind ?? "logo"}
        sourceFile={cropModalState?.file ?? null}
        busy={uploadingMediaKind !== null}
        onCancel={() => {
          if (uploadingMediaKind === null) {
            setCropModalState(null);
          }
        }}
        onConfirm={handleConfirmCroppedUpload}
      />
    </main>
  );
}

function Metric({ icon, label, value, foot }: { icon: ReactNode; label: string; value: string; foot: string }) {
  return (
    <div className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span>{icon}</span>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-foot">{foot}</div>
    </div>
  );
}

function StatusBadge({ status, label }: { status: string; label?: string }) {
  const kind = /active|verified|quoted|accepted|issued/i.test(status) && !/inactive/i.test(status)
    ? "success"
    : /archived|rejected|suspend|closed|expired/i.test(status)
    ? "danger"
    : /pending|draft|submitted|under_review|in_review/i.test(status)
    ? "warning"
    : "info";
  return <span className={`badge badge--${kind}`}>{label || status}</span>;
}

function ShopVerificationBadge({ verificationStatus }: { verificationStatus: string }) {
  const kind =
    verificationStatus === "verified"
      ? "success"
      : verificationStatus === "rejected" || verificationStatus === "suspended"
      ? "danger"
      : "warning";
  return <span className={`badge badge--${kind}`}>Verification: {verificationStatus}</span>;
}
