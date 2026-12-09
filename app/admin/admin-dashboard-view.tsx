"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceSwitcher } from "@/components/auth/workspace-switcher";
import {
  AlertTriangle,
  Ban,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Coins,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  Gem,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useDemoStore } from "@/components/demo-store";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { AdminTaxonomyPanel } from "./admin-taxonomy-panel";
import { AdminShowroomDetailModal } from "./components/admin-showroom-detail-modal";
import { AdminProductDetailModal } from "./components/admin-product-detail-modal";
import { AdminAccountsPanel } from "./components/admin-accounts-panel";
import { AdminOrdersPanel } from "./components/admin-orders-panel";
import {
  AdminAuditExplorerPanel,
  AdminContentModerationPanel,
  AdminPlatformSettingsPanel,
} from "./components/admin-content-settings-audit-panels";
import { AdminNotificationsPanel } from "./components/admin-notifications-panel";
import { AdminSubscriptionsPanel } from "./components/admin-subscriptions-panel";
import { AdminAnalyticsPanel } from "./components/admin-analytics-panel";
import {
  AdminPaymentsRefundsPanel,
  AdminShipmentsPanel,
} from "./components/admin-payments-shipments-panels";
import { AdminSecurityRolesPanel } from "./components/admin-security-roles-panel";
import { AdminFounderDepartmentsPanel } from "./components/admin-founder-departments-panel";
import type { FounderDepartmentsWorkspaceDTO } from "@/actions/founder";
import type { FounderFunctionalRole, FounderRoleCode } from "@/lib/admin/founder-authority";
import {
  assignAdminEngagementReportAction,
  listAdminAssignableAdminsAction,
  type AssignableAdminOption,
} from "@/actions/admin-governance";
import { signOutAction, type PortalType } from "@/actions/auth";
import {
  getAdminDashboardSummaryAction,
  getAdminQuotationChainAction,
  listAdminAuditLogsAction,
  listAdminCustomRequestsAction,
  listAdminEngagementReportsAction,
  listAdminEngagementWorkspaceAction,
  listAdminEnquiriesAction,
  listAdminProductsAction,
  listAdminShopsAction,
  listAdminUsersAction,
  moderateProductAction,
  reviewAdminEngagementReportAction,
  toggleAdminUserStatusAction,
  verifyShopAction,
  type AdminAuditLogRecord,
  type AdminCustomRequestRecord,
  type AdminDashboardSummary,
  type AdminEngagementEnquiryRecord,
  type AdminEnquiryRecord,
  type AdminProductRecord,
  type AdminQuotationChainResult,
  type AdminShopRecord,
  type AdminUserRecord,
} from "@/actions/admin";
import type {
  PaginatedResult,
  SerializedEngagementReport,
} from "@/lib/engagement/types";
import {
  enterManualGoldRateAction,
  getAdminGoldRateDashboardAction,
  markGoldRateInvalidAction,
  syncLiveGoldRatesAction,
  updatePlatformPricingPolicyAction,
  type AdminGoldRateDashboardDTO,
} from "@/actions/pricing";
import {
  getAdminTaxonomyWorkspaceAction,
  type AdminTaxonomyWorkspaceDTO,
} from "@/actions/taxonomy";
import {
  DEFAULT_PRICING_POLICY,
  type PricingPolicyConfig,
  type RateMetalType,
  type RateType,
  type RateWeightUnit,
} from "@/lib/pricing/types";
import type { ProductStatus } from "@/lib/catalogue/schemas";
import {
  emitSessionUpdated,
  exportRowsToCsv,
  formatAvailabilityLabel,
  formatInrAmount,
  formatProductStatusLabel,
  formatStockModeLabel,
  formatWeightGrams,
  niceDate,
  PLACEHOLDER_JEWELLERY_IMAGE,
} from "@/lib/catalogue/formatters";

type AdminSection =
  | "overview"
  | "departments"
  | "verification"
  | "catalogue"
  | "orders"
  | "payments"
  | "shipments"
  | "customers"
  | "sellers"
  | "enquiries"
  | "content"
  | "audit"
  | "settings"
  | "security"
  | "pricing"
  | "taxonomy"
  | "notifications"
  | "subscriptions"
  | "analytics"
  | "users";

type AdminNavGroup = "operations" | "governance" | "accounts" | "finance" | "security";

const ADMIN_GROUPS: Array<{ id: AdminNavGroup; label: string }> = [
  { id: "operations", label: "Operations & Fulfilment" },
  { id: "governance", label: "Marketplace Governance" },
  { id: "accounts", label: "Accounts & Identities" },
  { id: "finance", label: "Finance, BI & Messaging" },
  { id: "security", label: "Roles, Security & Config" },
];

interface AdminDashboardViewProps {
  user: {
    id: string;
    displayName: string;
    email: string | null;
    platformRoles: string[];
    founderIdentity?: {
      isFounder: boolean;
      roleCode: FounderRoleCode | null;
      functionalRole: FounderFunctionalRole | null;
      title: "Co-Founder & CEO" | "Co-Founder & CTO" | null;
    };
  };
  availablePortals?: PortalType[];
  initialDepartmentsWorkspace?: FounderDepartmentsWorkspaceDTO | null;
  initialDepartmentsWorkspaceError?: string | null;
  initialSummary: AdminDashboardSummary | null;
  initialSummaryError: string | null;
  initialShops: AdminShopRecord[];
  initialShopsError: string | null;
  initialProducts: AdminProductRecord[];
  initialProductsError: string | null;
  initialEnquiries: AdminEnquiryRecord[];
  initialEnquiriesError: string | null;
  initialAuditLogs: AdminAuditLogRecord[];
  initialAuditLogsError: string | null;
  initialUsers: AdminUserRecord[];
  initialUsersError: string | null;
  initialPricingDashboard?: AdminGoldRateDashboardDTO | null;
  initialPricingDashboardError?: string | null;
  initialTaxonomyWorkspace?: AdminTaxonomyWorkspaceDTO | null;
  initialTaxonomyWorkspaceError?: string | null;
  initialEngagementWorkspace?: PaginatedResult<AdminEngagementEnquiryRecord> | null;
  initialCustomRequests?: PaginatedResult<AdminCustomRequestRecord> | null;
  initialEngagementReports?: PaginatedResult<SerializedEngagementReport> | null;
}

const ADMIN_SECTIONS: Array<{ id: AdminSection; label: string; group: AdminNavGroup; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Marketplace Overview", group: "operations", icon: LayoutDashboard },
  { id: "departments", label: "Founder & 6 Departments", group: "operations", icon: ShieldCheck },
  { id: "orders", label: "Orders, Quotes & Disputes", group: "operations", icon: ShoppingBag },
  { id: "payments", label: "Payments & Refunds", group: "operations", icon: CreditCard },
  { id: "shipments", label: "Collection & Shipments", group: "operations", icon: Truck },
  { id: "verification", label: "Storefronts & KYC Verification", group: "governance", icon: ShieldCheck },
  { id: "catalogue", label: "Product Moderation", group: "governance", icon: Package },
  { id: "content", label: "Content Moderation", group: "governance", icon: Edit3 },
  { id: "taxonomy", label: "Categories & Attributes", group: "governance", icon: Layers },
  { id: "enquiries", label: "Enquiries & Reports", group: "governance", icon: ClipboardList },
  { id: "customers", label: "Customer Management", group: "accounts", icon: Users },
  { id: "sellers", label: "Jeweller & Team Oversight", group: "accounts", icon: Store },
  { id: "users", label: "All Platform Accounts", group: "accounts", icon: UserCheck },
  { id: "subscriptions", label: "Subscriptions & Plans", group: "finance", icon: CreditCard },
  { id: "pricing", label: "Gold Rates & Pricing", group: "finance", icon: Coins },
  { id: "analytics", label: "Analytics & Exports", group: "finance", icon: TrendingUp },
  { id: "notifications", label: "Notifications & Broadcasts", group: "finance", icon: Bell },
  { id: "security", label: "Roles & Security Monitor", group: "security", icon: Lock },
  { id: "audit", label: "Audit Logs", group: "security", icon: FileText },
  { id: "settings", label: "Platform Configuration", group: "security", icon: Settings },
];

export default function AdminDashboardView({
  user,
  availablePortals = ["admin"],
  initialDepartmentsWorkspace = null,
  initialDepartmentsWorkspaceError = null,
  initialSummary,
  initialSummaryError,
  initialShops,
  initialShopsError,
  initialProducts,
  initialProductsError,
  initialEnquiries,
  initialEnquiriesError,
  initialAuditLogs,
  initialAuditLogsError,
  initialUsers,
  initialUsersError,
  initialPricingDashboard = null,
  initialPricingDashboardError = null,
  initialTaxonomyWorkspace = null,
  initialTaxonomyWorkspaceError = null,
  initialEngagementWorkspace = null,
  initialCustomRequests = null,
  initialEngagementReports = null,
}: AdminDashboardViewProps) {
  const router = useRouter();
  const { showToast } = useDemoStore();

  const [section, setSection] = useState<AdminSection>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [summary, setSummary] = useState<AdminDashboardSummary | null>(initialSummary);
  const [summaryError, setSummaryError] = useState<string | null>(initialSummaryError);
  const [shops, setShops] = useState<AdminShopRecord[]>(initialShops);
  const [shopsError, setShopsError] = useState<string | null>(initialShopsError);
  const [products, setProducts] = useState<AdminProductRecord[]>(initialProducts);
  const [productsError, setProductsError] = useState<string | null>(initialProductsError);
  const [enquiries, setEnquiries] = useState<AdminEnquiryRecord[]>(initialEnquiries);
  const [enquiriesError, setEnquiriesError] = useState<string | null>(initialEnquiriesError);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>(initialAuditLogs);
  const [auditLogsError, setAuditLogsError] = useState<string | null>(initialAuditLogsError);
  const [users, setUsers] = useState<AdminUserRecord[]>(initialUsers);
  const [usersError, setUsersError] = useState<string | null>(initialUsersError);
  const [pricingDashboard, setPricingDashboard] = useState<AdminGoldRateDashboardDTO | null>(
    initialPricingDashboard
  );
  const [pricingDashboardError, setPricingDashboardError] = useState<string | null>(
    initialPricingDashboardError
  );
  const [taxonomyWorkspace, setTaxonomyWorkspace] = useState<AdminTaxonomyWorkspaceDTO | null>(
    initialTaxonomyWorkspace
  );
  const [taxonomyWorkspaceError, setTaxonomyWorkspaceError] = useState<string | null>(
    initialTaxonomyWorkspaceError
  );

  // Manual Fallback Rate Form State
  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const [rateForm, setRateForm] = useState({
    metalType: "gold" as RateMetalType,
    purityCode: "916",
    rateType: "SPOT" as RateType,
    originalValue: "",
    originalUnit: "10g" as RateWeightUnit,
    effectiveDate: todayIsoDate,
    marketSessionLabel: "Admin Manual Reference",
    isHolidayOrWeekend: false,
    sourceReference: "",
    notes: "",
  });
  const [submittingRate, setSubmittingRate] = useState(false);
  const [syncingFeed, setSyncingFeed] = useState(false);

  // Rate Invalidation Modal State
  const [invalidatingRateId, setInvalidatingRateId] = useState<string | null>(null);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [submittingInvalidate, setSubmittingInvalidate] = useState(false);

  // Configurable Platform Policy State
  const [policyForm, setPolicyForm] = useState<PricingPolicyConfig>(
    initialPricingDashboard?.policy ?? DEFAULT_PRICING_POLICY
  );
  const [policyReason, setPolicyReason] = useState("");
  const [submittingPolicy, setSubmittingPolicy] = useState(false);

  // Filters
  const [query, setQuery] = useState("");
  const [shopStatusFilter, setShopStatusFilter] = useState("all");
  const [productStatusFilter, setProductStatusFilter] = useState("all");
  const [enquiryStatusFilter, setEnquiryStatusFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");

  // Module 07 Engagement Governance Console State
  const [engagementSubTab, setEngagementSubTab] = useState<"enquiries" | "custom_requests" | "reports">(
    "enquiries"
  );
  const [engWorkspace, setEngWorkspace] = useState<PaginatedResult<AdminEngagementEnquiryRecord>>(
    initialEngagementWorkspace ?? { items: [], totalCount: 0, page: 1, limit: 15, totalPages: 1 }
  );
  const [engTypeFilter, setEngTypeFilter] = useState("all");
  const [engSearch, setEngSearch] = useState("");
  const [engLoading, setEngLoading] = useState(false);

  const [customReqWorkspace, setCustomReqWorkspace] = useState<PaginatedResult<AdminCustomRequestRecord>>(
    initialCustomRequests ?? { items: [], totalCount: 0, page: 1, limit: 15, totalPages: 1 }
  );
  const [customReqStatusFilter, setCustomReqStatusFilter] = useState("all");
  const [customReqSearch, setCustomReqSearch] = useState("");
  const [customReqLoading, setCustomReqLoading] = useState(false);

  const [reportsWorkspace, setReportsWorkspace] = useState<PaginatedResult<SerializedEngagementReport>>(
    initialEngagementReports ?? { items: [], totalCount: 0, page: 1, limit: 15, totalPages: 1 }
  );

  // Module 08 Governance Dossier & Report Assignment State
  const [dossierShopId, setDossierShopId] = useState<string | null>(null);
  const [dossierProductId, setDossierProductId] = useState<string | null>(null);
  const [assignableAdmins, setAssignableAdmins] = useState<AssignableAdminOption[]>([]);
  const [assigningReportId, setAssigningReportId] = useState<string | null>(null);
  const [reportStatusFilter, setReportStatusFilter] = useState("all");
  const [reportsLoading, setReportsLoading] = useState(false);

  const [quotationChainLoading, setQuotationChainLoading] = useState(false);
  const [quotationChainResult, setQuotationChainResult] = useState<AdminQuotationChainResult | null>(null);

  const [moderatingReport, setModeratingReport] = useState<SerializedEngagementReport | null>(null);
  const [reportNextStatus, setReportNextStatus] = useState<"under_review" | "resolved" | "dismissed">(
    "under_review"
  );
  const [reportResolutionAction, setReportResolutionAction] = useState("");
  const [reportAdminNotes, setReportAdminNotes] = useState("");
  const [submittingReportReview, setSubmittingReportReview] = useState(false);

  // Shop verification modal state
  const [verifyingShop, setVerifyingShop] = useState<AdminShopRecord | null>(null);
  const [verifyNextStatus, setVerifyNextStatus] = useState<
    "verified" | "under_review" | "rejected" | "suspended"
  >("verified");
  const [verifyReason, setVerifyReason] = useState("");
  const [allowWithoutBranch, setAllowWithoutBranch] = useState(false);
  const [submittingVerify, setSubmittingVerify] = useState(false);

  // Product moderation modal state
  const [moderatingProduct, setModeratingProduct] = useState<AdminProductRecord | null>(null);
  const [moderateNextStatus, setModerateNextStatus] = useState<ProductStatus>("active");
  const [moderateReason, setModerateReason] = useState("");
  const [submittingModerate, setSubmittingModerate] = useState(false);

  // User account status modal state
  const [moderatingUser, setModeratingUser] = useState<AdminUserRecord | null>(null);
  const [userNextStatus, setUserNextStatus] = useState<"active" | "suspended">("suspended");
  const [userActionReason, setUserActionReason] = useState("");
  const [submittingUserStatus, setSubmittingUserStatus] = useState(false);

  const hasFounderOrSuperAdmin =
    user.platformRoles.includes("founder_ceo") ||
    user.platformRoles.includes("founder_cto") ||
    user.platformRoles.includes("super_admin");
  const canVerifyShops =
    hasFounderOrSuperAdmin || user.platformRoles.includes("verification_admin");
  const canModerateProducts =
    hasFounderOrSuperAdmin || user.platformRoles.includes("moderation_admin");
  const canManageUsers = hasFounderOrSuperAdmin;

  async function fetchEngagementEnquiries(overrides?: {
    page?: number;
    status?: string;
    enquiryType?: string;
    search?: string;
  }) {
    setEngLoading(true);
    const res = await listAdminEngagementWorkspaceAction({
      page: overrides?.page ?? engWorkspace.page,
      limit: 15,
      status: overrides?.status ?? enquiryStatusFilter,
      enquiryType: overrides?.enquiryType ?? engTypeFilter,
      search: overrides?.search !== undefined ? overrides.search : engSearch,
    });
    setEngLoading(false);
    if (res.success) {
      setEngWorkspace(res.data);
      setEnquiriesError(null);
    } else {
      showToast(res.error.message || "Could not load platform enquiries.", "error");
    }
  }

  async function fetchCustomRequests(overrides?: {
    page?: number;
    status?: string;
    search?: string;
  }) {
    setCustomReqLoading(true);
    const res = await listAdminCustomRequestsAction({
      page: overrides?.page ?? customReqWorkspace.page,
      limit: 15,
      status: overrides?.status ?? customReqStatusFilter,
      search: overrides?.search !== undefined ? overrides.search : customReqSearch,
    });
    setCustomReqLoading(false);
    if (res.success) {
      setCustomReqWorkspace(res.data);
    } else {
      showToast(res.error.message || "Could not load custom jewellery requests.", "error");
    }
  }

  async function fetchEngagementReports(overrides?: {
    page?: number;
    status?: string;
  }) {
    setReportsLoading(true);
    const res = await listAdminEngagementReportsAction({
      page: overrides?.page ?? reportsWorkspace.page,
      limit: 15,
      status: overrides?.status ?? reportStatusFilter,
    });
    setReportsLoading(false);
    if (res.success) {
      setReportsWorkspace(res.data);
    } else {
      showToast(res.error.message || "Could not load flagged reports.", "error");
    }
  }

  async function openQuotationChainModal(enquiryId: string) {
    setQuotationChainLoading(true);
    setQuotationChainResult(null);
    const res = await getAdminQuotationChainAction(enquiryId);
    setQuotationChainLoading(false);
    if (!res.success) {
      showToast(res.error.message || "Could not load quotation chain.", "error");
      return;
    }
    setQuotationChainResult(res.data);
  }

  function openReportModerationModal(rep: SerializedEngagementReport) {
    setModeratingReport(rep);
    setReportNextStatus(
      rep.status === "resolved" || rep.status === "dismissed" ? rep.status : "under_review"
    );
    setReportResolutionAction(rep.resolutionAction ?? "");
    setReportAdminNotes(rep.adminNotes ?? "");
  }

  async function handleSubmitReportModeration(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!moderatingReport) return;
    if (reportAdminNotes.trim().length < 3) {
      showToast("Mandatory audit moderation notes (min 3 chars) are required.", "error");
      return;
    }
    setSubmittingReportReview(true);
    const res = await reviewAdminEngagementReportAction({
      reportId: moderatingReport.id,
      status: reportNextStatus,
      resolutionAction: reportResolutionAction.trim() || null,
      adminNotes: reportAdminNotes.trim(),
    });
    setSubmittingReportReview(false);
    if (!res.success) {
      showToast(res.error.message || "Could not moderate engagement report.", "error");
      return;
    }
    showToast(`Moderated report (${res.data.status}) with immutable audit log.`, "success");
    setModeratingReport(null);
    await fetchEngagementReports();
  }

  async function ensureAssignableAdminsLoaded() {
    if (assignableAdmins.length > 0) return;
    const res = await listAdminAssignableAdminsAction();
    if (res.success) {
      setAssignableAdmins(res.data);
    }
  }

  async function handleAssignReport(reportId: string, assignedAdminId: string | null) {
    setAssigningReportId(reportId);
    const res = await assignAdminEngagementReportAction({
      reportId,
      assignedAdminId,
    });
    setAssigningReportId(null);
    if (!res.success) {
      showToast(res.error.message || "Could not assign engagement report.", "error");
      return;
    }
    showToast(
      assignedAdminId ? "Assigned report to administrator." : "Cleared report assignment.",
      "success"
    );
    await fetchEngagementReports();
  }

  async function refreshAll() {
    setRefreshing(true);
    const [sRes, shRes, pRes, eRes, lRes, uRes, prRes, taxRes, ewRes, crRes, repRes] = await Promise.all([
      getAdminDashboardSummaryAction(),
      listAdminShopsAction(),
      listAdminProductsAction(),
      listAdminEnquiriesAction(),
      listAdminAuditLogsAction(100),
      listAdminUsersAction(),
      getAdminGoldRateDashboardAction(),
      getAdminTaxonomyWorkspaceAction(),
      listAdminEngagementWorkspaceAction({
        page: engWorkspace.page,
        limit: 15,
        status: enquiryStatusFilter,
        enquiryType: engTypeFilter,
        search: engSearch,
      }),
      listAdminCustomRequestsAction({
        page: customReqWorkspace.page,
        limit: 15,
        status: customReqStatusFilter,
        search: customReqSearch,
      }),
      listAdminEngagementReportsAction({
        page: reportsWorkspace.page,
        limit: 15,
        status: reportStatusFilter,
      }),
    ]);

    if (sRes.success) {
      setSummary(sRes.data);
      setSummaryError(null);
    } else {
      setSummaryError(sRes.error.message);
    }

    if (shRes.success) {
      setShops(shRes.data);
      setShopsError(null);
    } else {
      setShopsError(shRes.error.message);
    }

    if (pRes.success) {
      setProducts(pRes.data);
      setProductsError(null);
    } else {
      setProductsError(pRes.error.message);
    }

    if (eRes.success) {
      setEnquiries(eRes.data);
      setEnquiriesError(null);
    } else {
      setEnquiriesError(eRes.error.message);
    }

    if (lRes.success) {
      setAuditLogs(lRes.data);
      setAuditLogsError(null);
    } else {
      setAuditLogsError(lRes.error.message);
    }

    if (uRes.success) {
      setUsers(uRes.data);
      setUsersError(null);
    } else {
      setUsersError(uRes.error.message);
    }

    if (prRes.success) {
      setPricingDashboard(prRes.data);
      setPolicyForm(prRes.data.policy);
      setPricingDashboardError(null);
    } else {
      setPricingDashboardError(prRes.error.message);
    }

    if (taxRes.success) {
      setTaxonomyWorkspace(taxRes.data);
      setTaxonomyWorkspaceError(null);
    } else {
      setTaxonomyWorkspaceError(taxRes.error.message);
    }

    if (ewRes.success) {
      setEngWorkspace(ewRes.data);
    }
    if (crRes.success) {
      setCustomReqWorkspace(crRes.data);
    }
    if (repRes.success) {
      setReportsWorkspace(repRes.data);
    }

    setRefreshing(false);
  }

  const normalizedPerGramPreview = useMemo(() => {
    const val = Number(rateForm.originalValue);
    if (!Number.isFinite(val) || val <= 0) return null;
    const divisor =
      rateForm.originalUnit === "1g"
        ? 1
        : rateForm.originalUnit === "10g"
        ? 10
        : rateForm.originalUnit === "100g"
        ? 100
        : 1000;
    return (val / divisor).toFixed(2);
  }, [rateForm.originalValue, rateForm.originalUnit]);

  async function handleSubmitManualRate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmittingRate(true);
    const res = await enterManualGoldRateAction({
      metalType: rateForm.metalType,
      purityCode: rateForm.purityCode.trim(),
      rateType: rateForm.rateType,
      originalValue: rateForm.originalValue.trim(),
      originalUnit: rateForm.originalUnit,
      effectiveDate: rateForm.effectiveDate,
      marketSessionLabel: rateForm.marketSessionLabel.trim() || null,
      isHolidayOrWeekend: rateForm.isHolidayOrWeekend,
      sourceReference: rateForm.sourceReference.trim() || null,
      notes: rateForm.notes.trim(),
    });
    setSubmittingRate(false);

    if (!res.success) {
      showToast(res.error.message || "Could not record manual benchmark rate.", "error");
      return;
    }

    showToast(
      `Saved ${res.data.rate.metalType.toUpperCase()} ${res.data.rate.purityCode} fallback rate (${formatInrAmount(
        res.data.rate.ratePerGram,
        res.data.rate.currency
      )}/g) & recalculated ${res.data.recalculatedCount} dynamic items.`,
      "success"
    );
    setRateForm((prev) => ({ ...prev, originalValue: "", notes: "" }));
    await refreshAll();
  }

  async function handleSyncProviderFeed() {
    setSyncingFeed(true);
    const res = await syncLiveGoldRatesAction();
    setSyncingFeed(false);
    if (!res.success) {
      showToast(res.error.message || "Provider sync action failed.", "error");
      return;
    }
    showToast(res.data.message, res.data.ok ? "success" : "info");
    if (res.data.syncedCount > 0) {
      await refreshAll();
    }
  }

  async function handleConfirmInvalidateRate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!invalidatingRateId) return;
    setSubmittingInvalidate(true);
    const res = await markGoldRateInvalidAction(invalidatingRateId, invalidateReason.trim());
    setSubmittingInvalidate(false);
    if (!res.success) {
      showToast(res.error.message || "Could not invalidate rate.", "error");
      return;
    }
    showToast(`Rate invalidated & ${res.data.recalculatedCount} products recalculated.`, "info");
    setInvalidatingRateId(null);
    setInvalidateReason("");
    await refreshAll();
  }

  async function handleSavePolicy(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (policyReason.trim().length < 3) {
      showToast("Mandatory audit reason (min 3 chars) is required to update platform pricing policy.", "error");
      return;
    }
    setSubmittingPolicy(true);
    const res = await updatePlatformPricingPolicyAction(policyForm, policyReason.trim());
    setSubmittingPolicy(false);
    if (!res.success) {
      showToast(res.error.message || "Policy update rejected.", "error");
      return;
    }
    showToast(
      `Updated platform pricing policy & recalculated ${res.data.recalculatedCount} dynamic snapshots.`,
      "success"
    );
    setPolicyReason("");
    await refreshAll();
  }

  const pendingShopsCount = useMemo(
    () => shops.filter((s) => s.verificationStatus === "submitted" || s.verificationStatus === "under_review").length,
    [shops]
  );

  const filteredShops = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shops.filter((s) => {
      const matchesStatus = shopStatusFilter === "all" || s.verificationStatus === shopStatusFilter;
      const matchesQ =
        !q ||
        `${s.displayName} ${s.legalName || ""} ${s.slug} ${s.locality || ""} ${s.contactEmail || ""}`
          .toLowerCase()
          .includes(q);
      return matchesStatus && matchesQ;
    });
  }, [shops, shopStatusFilter, query]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      const matchesStatus = productStatusFilter === "all" || p.status === productStatusFilter;
      const matchesQ =
        !q || `${p.title} ${p.sku || ""} ${p.shop.displayName} ${p.category?.name || ""}`.toLowerCase().includes(q);
      return matchesStatus && matchesQ;
    });
  }, [products, productStatusFilter, query]);

  const filteredEnquiries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enquiries.filter((e) => {
      const matchesStatus = enquiryStatusFilter === "all" || e.status === enquiryStatusFilter;
      const matchesQ =
        !q ||
        `${e.customerName} ${e.customerEmail} ${e.shopName} ${e.productTitle || ""} ${e.message}`
          .toLowerCase()
          .includes(q);
      return matchesStatus && matchesQ;
    });
  }, [enquiries, enquiryStatusFilter, query]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      const matchesFilter =
        userFilter === "all" ||
        u.accountStatus === userFilter ||
        (userFilter === "admin" && u.platformRoles.length > 0) ||
        (userFilter === "seller" && u.shopMemberships.length > 0);
      const matchesQ =
        !q || `${u.displayName || ""} ${u.email || ""} ${u.phone || ""} ${u.id}`.toLowerCase().includes(q);
      return matchesFilter && matchesQ;
    });
  }, [users, userFilter, query]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((l) =>
      `${l.action} ${l.entityType} ${l.entityId} ${l.actorName || ""} ${l.actorEmail || ""} ${l.shopName || ""} ${l.reason || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [auditLogs, query]);

  // Modal triggers & handlers
  function openVerifyModal(s: AdminShopRecord, presetStatus: "verified" | "under_review" | "rejected" | "suspended") {
    setVerifyingShop(s);
    setVerifyNextStatus(presetStatus);
    setAllowWithoutBranch(false);
    setVerifyReason(
      presetStatus === "verified"
        ? `Verified showroom application for ${s.displayName}`
        : presetStatus === "under_review"
        ? `Moved ${s.displayName} to under review`
        : ""
    );
  }

  async function handleSubmitVerify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!verifyingShop) return;
    if (verifyReason.trim().length < 3) {
      showToast("Please provide an administrative audit reason (min 3 characters).", "error");
      return;
    }

    setSubmittingVerify(true);
    const res = await verifyShopAction(verifyingShop.id, verifyNextStatus, verifyReason.trim(), {
      allowWithoutPhysicalBranch: allowWithoutBranch,
    });
    setSubmittingVerify(false);

    if (!res.success) {
      showToast(res.error.message || "Could not update showroom verification.", "error");
      return;
    }

    showToast(`Updated ${verifyingShop.displayName} verification status to ${res.data.verificationStatus}.`, "success");
    setVerifyingShop(null);
    setVerifyReason("");
    await refreshAll();
  }

  function openModerateProductModal(p: AdminProductRecord) {
    setModeratingProduct(p);
    setModerateNextStatus((p.status as ProductStatus) || "active");
    setModerateReason("");
  }

  async function handleSubmitProductModeration(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!moderatingProduct) return;

    if (moderateNextStatus === "rejected" && moderateReason.trim().length < 3) {
      showToast("A mandatory moderation reason (min 3 characters) is required when rejecting a product.", "error");
      return;
    }

    setSubmittingModerate(true);
    const res = await moderateProductAction(
      moderatingProduct.id,
      moderateNextStatus,
      moderateReason.trim() || undefined
    );
    setSubmittingModerate(false);

    if (!res.success) {
      showToast(res.error.message || "Could not moderate listing.", "error");
      return;
    }

    showToast(
      `Moderated "${moderatingProduct.title}" → ${formatProductStatusLabel(res.data.status)}.`,
      "success"
    );
    setModeratingProduct(null);
    setModerateReason("");
    await refreshAll();
  }

  function openUserStatusModal(u: AdminUserRecord) {
    setModeratingUser(u);
    setUserNextStatus(u.accountStatus === "active" ? "suspended" : "active");
    setUserActionReason("");
  }

  async function handleSubmitUserStatus(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!moderatingUser) return;
    if (userActionReason.trim().length < 3) {
      showToast("Audit reason (min 3 characters) is required.", "error");
      return;
    }

    setSubmittingUserStatus(true);
    const res = await toggleAdminUserStatusAction(moderatingUser.id, userNextStatus, userActionReason.trim());
    setSubmittingUserStatus(false);

    if (!res.success) {
      showToast(res.error.message || "Could not update user account status.", "error");
      return;
    }

    showToast(`User account updated to "${res.data.accountStatus}".`, "success");
    setModeratingUser(null);
    setUserActionReason("");
    await refreshAll();
  }

  async function handleSignOut() {
    setSigningOut(true);
    const res = await signOutAction();
    emitSessionUpdated();
    if (res.success) {
      showToast("Signed out of Platform Administration.", "info");
      router.push("/admin/login");
      router.refresh();
    } else {
      showToast(res.error.message, "error");
      setSigningOut(false);
    }
  }

  function navigateSection(next: AdminSection) {
    setSection(next);
    setQuery("");
    setSidebarOpen(false);
  }

  return (
    <main className="dashboard-shell portal-shell--admin" id="main-content">
      {sidebarOpen && (
        <div
          className="dashboard-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      {/* Sidebar */}
      <aside className={`dashboard-sidebar ${sidebarOpen ? "is-open" : ""}`} aria-label="Platform administration navigation">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingRight: 8 }}>
          <div className="sidebar-label" style={{ marginBottom: 0 }}>AURIVON Governance Console</div>
          <ThemeToggle compact />
        </div>
        <div style={{ height: 10 }} />

        <div style={{ padding: "0 8px 14px" }}>
          <div
            style={{
              background: "rgba(30, 41, 59, 0.72)",
              border: "1px solid rgba(96, 165, 250, 0.28)",
              borderRadius: "var(--radius)",
              padding: "10px 12px",
            }}
          >
            <div
              style={{
                fontSize: 10,
                fontWeight: 800,
                textTransform: "uppercase",
                color: "#7dd3fc",
                letterSpacing: "0.06em",
                marginBottom: 4,
              }}
            >
              {user.founderIdentity?.isFounder
                ? user.founderIdentity.title
                : "Administrator Session"}
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#f8fafc", display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldCheck size={14} color="#60a5fa" /> {user.displayName}
            </div>
            {user.email && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{user.email}</div>}
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
              {user.platformRoles.map((r) => (
                <span key={r} className="badge badge--info" style={{ fontSize: 9.5 }}>
                  {r}
                </span>
              ))}
            </div>
          </div>
        </div>

        {ADMIN_GROUPS.map((group) => (
          <div key={group.id}>
            <div className="sidebar-label" style={{ marginTop: group.id === "operations" ? 6 : 16 }}>
              {group.label}
            </div>
            {ADMIN_SECTIONS.filter((s) => s.group === group.id).map((s) => {
              const Icon = s.icon;
              const badge =
                s.id === "verification"
                  ? pendingShopsCount
                  : s.id === "taxonomy"
                  ? taxonomyWorkspace?.tree.nodes.length ?? 0
                  : s.id === "catalogue"
                  ? products.length
                  : s.id === "enquiries"
                  ? engWorkspace.totalCount || enquiries.length
                  : 0;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`sidebar-link ${section === s.id ? "is-active" : ""}`}
                  onClick={() => navigateSection(s.id)}
                >
                  <Icon size={16} />
                  <span style={{ flex: 1, textAlign: "left" }}>{s.label}</span>
                  {badge > 0 && <span className="nav-count">{badge}</span>}
                </button>
              );
            })}
          </div>
        ))}

        <div className="sidebar-label" style={{ marginTop: 20 }}>
          Authorized Portals &amp; Session
        </div>
        {availablePortals.includes("seller") && (
          <Link className="sidebar-link" href="/seller/dashboard">
            <Store size={16} /> Switch to Jeweller Portal
          </Link>
        )}
        <Link className="sidebar-link" href="/customer/account">
          <UserCheck size={16} /> Customer Portal
        </Link>
        <Link className="sidebar-link" href="/">
          <Gem size={16} /> Public Marketplace
        </Link>
        <button
          type="button"
          className="sidebar-link"
          disabled={signingOut}
          onClick={handleSignOut}
          style={{ color: "#fca5a5" }}
        >
          <LogOut size={16} /> {signingOut ? "Signing out..." : "Sign Out"}
        </button>
      </aside>

      {/* Main Content */}
      <section className="dashboard-main">
        <div className="dashboard-topbar">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <button
              type="button"
              className="icon-button mobile-menu-button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label="Toggle admin navigation"
            >
              <Menu size={17} />
            </button>
            <div>
              <nav className="portal-breadcrumbs" aria-label="Breadcrumb">
                <Link href="/admin/dashboard">Admin Console</Link>
                <ChevronRight size={12} aria-hidden="true" />
                <span>{ADMIN_GROUPS.find((g) => g.id === ADMIN_SECTIONS.find((s) => s.id === section)?.group)?.label}</span>
                <ChevronRight size={12} aria-hidden="true" />
                <strong>{ADMIN_SECTIONS.find((s) => s.id === section)?.label}</strong>
              </nav>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0 }}>{ADMIN_SECTIONS.find((s) => s.id === section)?.label}</h1>
                <span className="portal-badge-chip">Governance Console</span>
              </div>
              <p>Platform oversight, KYC approvals, moderation, payment/shipment monitoring, RBAC roles, and immutable audit trails.</p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <WorkspaceSwitcher
              currentPortal="admin"
              availablePortals={availablePortals}
              compact
            />
            <button
              type="button"
              className="button button--light button--sm"
              onClick={() => void refreshAll()}
              disabled={refreshing}
            >
              <RefreshCw size={13} /> {refreshing ? "Refreshing..." : "Refresh All"}
            </button>
          </div>
        </div>

        {/* SECTION: OVERVIEW */}
        {section === "overview" && (
          <>
            <div className="demo-banner" style={{ marginBottom: 20 }}>
              <ShieldCheck size={18} />
              <div>
                <strong>Server-Enforced Role Governance &amp; Audit Trail</strong>
                Every showroom verification transition, listing moderation decision, and account suspension is recorded
                atomically into the PostgreSQL <code>audit_logs</code> ledger.
              </div>
            </div>

            {summaryError && (
              <div className="panel">
                <ErrorState title="Could not load summary metrics" message={summaryError} onRetry={() => void refreshAll()} />
              </div>
            )}

            <div className="metric-grid">
              <Metric
                icon={<Store size={17} />}
                label="Verified Showrooms"
                value={`${summary?.verifiedShops ?? 0} / ${summary?.totalShops ?? shops.length}`}
                foot={`${summary?.pendingShops ?? pendingShopsCount} pending · ${summary?.suspendedShops ?? 0} suspended`}
              />
              <Metric
                icon={<Package size={17} />}
                label="Active Listings"
                value={`${summary?.activeProducts ?? 0} / ${summary?.totalProducts ?? products.length}`}
                foot={`${summary?.pendingReviewProducts ?? 0} pending review · ${summary?.rejectedProducts ?? 0} rejected`}
              />
              <Metric
                icon={<Flag size={17} />}
                label="Engagement & Reports"
                value={`${summary?.openReports ?? 0} open`}
                foot={`${summary?.totalEnquiries ?? enquiries.length} enquiries · ${summary?.totalCustomRequests ?? 0} custom briefs`}
              />
              <Metric
                icon={<Users size={17} />}
                label="Platform Accounts"
                value={String(summary?.totalUsers ?? users.length)}
                foot={`${summary?.suspendedUsers ?? 0} suspended account(s)`}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
              {/* Pending Onboarding Queue */}
              <div className="panel" style={{ marginBottom: 0 }}>
                <div className="panel-head">
                  <div>
                    <h2>Onboarding Review Queue</h2>
                    <p>Showrooms awaiting administrative verification</p>
                  </div>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => navigateSection("verification")}
                  >
                    Open Queue
                  </button>
                </div>
                <div className="panel-body">
                  {pendingShopsCount === 0 ? (
                    <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>
                      All onboarding applications have been processed.
                    </p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {shops
                        .filter((s) => s.verificationStatus === "submitted" || s.verificationStatus === "under_review")
                        .map((s) => (
                          <div
                            key={s.id}
                            style={{
                              padding: "10px 12px",
                              border: "1px solid var(--line)",
                              borderRadius: "var(--radius)",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 10,
                            }}
                          >
                            <div>
                              <strong style={{ display: "block", fontSize: 13 }}>{s.displayName}</strong>
                              <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                                {s.locality || "Nagpur"} · {s.productCount} products · {s.activeBranchCount} active branch
                                {s.activeBranchCount === 1 ? "" : "es"}
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                              <StatusBadge status={s.verificationStatus} />
                              {canVerifyShops && (
                                <button
                                  type="button"
                                  className="button button--gold button--sm"
                                  onClick={() => openVerifyModal(s, "verified")}
                                >
                                  Review
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Audit Logs */}
              <div className="panel" style={{ marginBottom: 0 }}>
                <div className="panel-head">
                  <div>
                    <h2>Recent Audit Activity</h2>
                    <p>Latest immutable governance events</p>
                  </div>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => navigateSection("audit")}
                  >
                    Full Ledger
                  </button>
                </div>
                <div className="panel-body">
                  {auditLogs.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>No audit events recorded yet.</p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {auditLogs.slice(0, 6).map((l) => (
                        <div
                          key={l.id}
                          style={{
                            padding: "10px 12px",
                            background: "var(--paper-2)",
                            borderRadius: "var(--radius)",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <strong style={{ fontSize: 12 }}>
                              <code>{l.action}</code>
                            </strong>
                            <span style={{ fontSize: 11, color: "var(--muted)" }}>{niceDate(l.createdAt)}</span>
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>
                            {l.reason || `${l.entityType} (${l.entityId})`}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* SECTION: GOLD RATES & PRICING ENGINE */}
        {section === "pricing" && (
          <div style={{ display: "grid", gap: 20 }}>
            {pricingDashboardError && (
              <div className="panel" style={{ marginBottom: 0 }}>
                <ErrorState
                  title="Gold Rate & Pricing Governance Unavailable"
                  message={pricingDashboardError}
                  onRetry={() => void refreshAll()}
                />
              </div>
            )}

            {pricingDashboard && (
              <>
                {/* Provider & Licensing Guardrail Banner */}
                <div
                  style={{
                    background: pricingDashboard.providerStatus.isOperational ? "var(--green-soft)" : "#fbf3df",
                    border: `1px solid ${pricingDashboard.providerStatus.isOperational ? "var(--green)" : "var(--gold)"}`,
                    borderRadius: "var(--radius)",
                    padding: "14px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flex: 1, minWidth: 260 }}>
                    {pricingDashboard.providerStatus.isOperational ? (
                      <ShieldCheck size={18} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} />
                    ) : (
                      <AlertTriangle size={18} color="var(--gold-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
                    )}
                    <div style={{ fontSize: 12.5 }}>
                      <strong style={{ display: "block", marginBottom: 3 }}>
                        Provider Feed: {pricingDashboard.providerStatus.activeProviderCode.toUpperCase()} ·{" "}
                        {pricingDashboard.providerStatus.isOperational ? "ACTIVE & LICENSED" : "UNACTIVATED (FAIL-CLOSED)"}
                      </strong>
                      <span style={{ color: "var(--muted)" }}>{pricingDashboard.providerStatus.notice}</span>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                        <span className={`badge ${pricingDashboard.providerStatus.enabledInEnv ? "badge--success" : "badge--warning"}`}>
                          Env Toggle: {pricingDashboard.providerStatus.enabledInEnv ? "true" : "false"}
                        </span>
                        <span className={`badge ${pricingDashboard.providerStatus.licenseConfirmedInEnv ? "badge--success" : "badge--warning"}`}>
                          Licence Confirmed (Env): {pricingDashboard.providerStatus.licenseConfirmedInEnv ? "yes" : "pending"}
                        </span>
                        <span className={`badge ${pricingDashboard.providerStatus.credentialsConfigured ? "badge--success" : "badge--info"}`}>
                          API Credentials: {pricingDashboard.providerStatus.credentialsConfigured ? "Present (Hidden)" : "Not Set"}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    disabled={syncingFeed || !canManageUsers}
                    onClick={() => void handleSyncProviderFeed()}
                  >
                    <RefreshCw size={13} /> {syncingFeed ? "Testing Feed..." : "Test / Sync Provider Feed"}
                  </button>
                </div>

                {/* Pricing Engine Metrics */}
                <div className="metric-grid" style={{ marginBottom: 0 }}>
                  <Metric
                    icon={<Coins size={17} />}
                    label="Dynamic Metal Profiles"
                    value={String(pricingDashboard.stats.dynamicProfileCount)}
                    foot="Auto-recalculated on rate changes"
                  />
                  <Metric
                    icon={<Sliders size={17} />}
                    label="Manual Fixed Profiles"
                    value={String(pricingDashboard.stats.manualFixedProfileCount)}
                    foot="Protected public price overrides"
                  />
                  <Metric
                    icon={<AlertTriangle size={17} />}
                    label="Rate Alerts (Stale / Missing)"
                    value={`${pricingDashboard.stats.staleSnapshotCount} / ${pricingDashboard.stats.rateUnavailableCount}`}
                    foot="Stale vs Rate-Pending snapshots"
                  />
                  <Metric
                    icon={<FileText size={17} />}
                    label="Immutable Quotations"
                    value={String(pricingDashboard.stats.issuedQuotationCount)}
                    foot="Locked snapshots across all versions"
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 20 }}>
                  {/* Manual Fallback Rate Entry Form */}
                  <div className="panel" style={{ marginBottom: 0 }}>
                    <div className="panel-head">
                      <div>
                        <h2>Admin Manual Fallback Rate Entry</h2>
                        <p>
                          Normalized automatically to ₹/1g with sanity guardrails &amp; batch recalculation (clearly labelled as fallback, never live).
                        </p>
                      </div>
                    </div>
                    <div className="panel-body">
                      <form onSubmit={handleSubmitManualRate}>
                        <div className="form-grid">
                          <div className="form-field">
                            <label htmlFor="mr-metal">Bullion Metal *</label>
                            <select
                              id="mr-metal"
                              disabled={!canManageUsers}
                              value={rateForm.metalType}
                              onChange={(e) =>
                                setRateForm({
                                  ...rateForm,
                                  metalType: e.target.value as RateMetalType,
                                  purityCode: e.target.value === "silver" ? "999" : "916",
                                })
                              }
                            >
                              <option value="gold">Gold</option>
                              <option value="silver">Silver</option>
                              <option value="platinum">Platinum</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-purity">Purity Code *</label>
                            <select
                              id="mr-purity"
                              disabled={!canManageUsers}
                              value={rateForm.purityCode}
                              onChange={(e) => setRateForm({ ...rateForm, purityCode: e.target.value })}
                            >
                              <option value="999">999 (24K / Fine)</option>
                              <option value="995">995 (Standard 995)</option>
                              <option value="916">916 (22K Hallmark)</option>
                              <option value="750">750 (18K Gold)</option>
                              <option value="585">585 (14K Gold)</option>
                              <option value="925">925 (Sterling Silver)</option>
                              <option value="950">950 (Platinum)</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-val">Rate Amount (₹) *</label>
                            <input
                              id="mr-val"
                              type="number"
                              step="0.01"
                              min="1"
                              required
                              disabled={!canManageUsers}
                              placeholder="e.g. 71500"
                              value={rateForm.originalValue}
                              onChange={(e) => setRateForm({ ...rateForm, originalValue: e.target.value })}
                            />
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-unit">Quoted Weight Unit *</label>
                            <select
                              id="mr-unit"
                              disabled={!canManageUsers}
                              value={rateForm.originalUnit}
                              onChange={(e) => setRateForm({ ...rateForm, originalUnit: e.target.value as RateWeightUnit })}
                            >
                              <option value="10g">Per 10 grams (IBJA Gold Standard)</option>
                              <option value="1g">Per 1 gram</option>
                              <option value="100g">Per 100 grams</option>
                              <option value="1kg">Per 1 kilogram (Silver Standard)</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-type">Session Type *</label>
                            <select
                              id="mr-type"
                              disabled={!canManageUsers}
                              value={rateForm.rateType}
                              onChange={(e) => setRateForm({ ...rateForm, rateType: e.target.value as RateType })}
                            >
                              <option value="SPOT">SPOT / Manual Reference</option>
                              <option value="AM">AM Session</option>
                              <option value="PM">PM Session</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-date">Effective Date (IST) *</label>
                            <input
                              id="mr-date"
                              type="date"
                              required
                              disabled={!canManageUsers}
                              value={rateForm.effectiveDate}
                              onChange={(e) => setRateForm({ ...rateForm, effectiveDate: e.target.value })}
                            />
                          </div>

                          <div className="form-field form-field--full">
                            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                disabled={!canManageUsers}
                                checked={rateForm.isHolidayOrWeekend}
                                onChange={(e) => setRateForm({ ...rateForm, isHolidayOrWeekend: e.target.checked })}
                                style={{ width: "auto" }}
                              />
                              Flag as Weekend / Bullion Market Holiday Carry-Forward Rate
                            </label>
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-ref">Source Citation (Optional)</label>
                            <input
                              id="mr-ref"
                              disabled={!canManageUsers}
                              placeholder="e.g. Manual Nagpur Jewellers Assn Ref"
                              value={rateForm.sourceReference}
                              onChange={(e) => setRateForm({ ...rateForm, sourceReference: e.target.value })}
                            />
                          </div>

                          <div className="form-field">
                            <label htmlFor="mr-notes">Mandatory Audit Notes *</label>
                            <input
                              id="mr-notes"
                              required
                              minLength={3}
                              disabled={!canManageUsers}
                              placeholder="e.g. Entered manual fallback rate pending feed approval"
                              value={rateForm.notes}
                              onChange={(e) => setRateForm({ ...rateForm, notes: e.target.value })}
                            />
                          </div>
                        </div>

                        {normalizedPerGramPreview && (
                          <div className="inline-note" style={{ marginTop: 12 }}>
                            <strong>Normalized Rate Preview:</strong>{" "}
                            {formatInrAmount(normalizedPerGramPreview, "INR")} per 1 gram (before seller adjustments).
                          </div>
                        )}

                        <div className="form-actions" style={{ marginTop: 14 }}>
                          <button type="submit" className="button button--gold" disabled={!canManageUsers || submittingRate}>
                            <Save size={14} /> {submittingRate ? "Saving & Recalculating..." : "Publish Fallback Rate"}
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>

                  {/* Configurable Platform Pricing Policy Editor */}
                  <div className="panel" style={{ marginBottom: 0 }}>
                    <div className="panel-head">
                      <div>
                        <h2>Configurable Business Policy Rules</h2>
                        <p>
                          Stored dynamically in <code>platform_settings[&apos;pricing.policy&apos;]</code> — zero hardcoded unapproved mandates.
                        </p>
                      </div>
                    </div>
                    <div className="panel-body">
                      <form onSubmit={handleSavePolicy}>
                        <div className="form-grid">
                          <div className="form-field">
                            <label htmlFor="pol-provider">Configured Rate Provider</label>
                            <select
                              id="pol-provider"
                              disabled={!canManageUsers}
                              value={policyForm.activeProviderCode}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  activeProviderCode: e.target.value as PricingPolicyConfig["activeProviderCode"],
                                })
                              }
                            >
                              <option value="none">none (Manual Admin Fallback Only)</option>
                              <option value="ibja_licensed">ibja_licensed (IBJA Commercial API)</option>
                              <option value="custom_json">custom_json (Authorized Bullion JSON)</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-session">Session Selection Rule</label>
                            <select
                              id="pol-session"
                              disabled={!canManageUsers}
                              value={policyForm.rateSelectionSession}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  rateSelectionSession: e.target.value as PricingPolicyConfig["rateSelectionSession"],
                                })
                              }
                            >
                              <option value="LATEST">Latest Valid (AM / PM / SPOT)</option>
                              <option value="PM">Prefer Closing PM Session</option>
                              <option value="AM">Prefer Opening AM Session</option>
                              <option value="SPOT">Spot Reference Only</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-stale">Stale After (Hours)</label>
                            <input
                              id="pol-stale"
                              type="number"
                              min="1"
                              max="720"
                              disabled={!canManageUsers}
                              value={policyForm.staleAfterHours}
                              onChange={(e) =>
                                setPolicyForm({ ...policyForm, staleAfterHours: Number(e.target.value || 36) })
                              }
                            />
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-carry">Holiday Max Carry (Hours)</label>
                            <input
                              id="pol-carry"
                              type="number"
                              min="12"
                              max="240"
                              disabled={!canManageUsers}
                              value={policyForm.weekendHolidayMaxCarryHours}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  weekendHolidayMaxCarryHours: Number(e.target.value || 84),
                                })
                              }
                            />
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-tax-pct">Tax / GST Rate (%)</label>
                            <input
                              id="pol-tax-pct"
                              disabled={!canManageUsers}
                              value={policyForm.taxRule.taxRatePercent}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  taxRule: { ...policyForm.taxRule, taxRatePercent: e.target.value },
                                })
                              }
                            />
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-tax-mode">Tax Display Mode</label>
                            <select
                              id="pol-tax-mode"
                              disabled={!canManageUsers}
                              value={policyForm.taxRule.displayMode}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  taxRule: {
                                    ...policyForm.taxRule,
                                    displayMode: e.target.value as "exclusive" | "inclusive",
                                  },
                                })
                              }
                            >
                              <option value="exclusive">Exclusive (Added to subtotal)</option>
                              <option value="inclusive">Inclusive (Informational split)</option>
                            </select>
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-city-amt">City Adjustment (₹/g)</label>
                            <input
                              id="pol-city-amt"
                              disabled={!canManageUsers}
                              value={policyForm.cityAdjustment.defaultAdjustmentPerGramInr}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  cityAdjustment: {
                                    ...policyForm.cityAdjustment,
                                    defaultAdjustmentPerGramInr: e.target.value,
                                  },
                                })
                              }
                            />
                          </div>

                          <div className="form-field">
                            <label htmlFor="pol-qt-valid">Default Quote Validity (Hours)</label>
                            <input
                              id="pol-qt-valid"
                              type="number"
                              min="1"
                              max="720"
                              disabled={!canManageUsers}
                              value={policyForm.quotationPolicy.defaultValidityHours}
                              onChange={(e) =>
                                setPolicyForm({
                                  ...policyForm,
                                  quotationPolicy: {
                                    ...policyForm.quotationPolicy,
                                    defaultValidityHours: Number(e.target.value || 24),
                                  },
                                })
                              }
                            />
                          </div>

                          <div className="form-field form-field--full" style={{ display: "grid", gap: 6 }}>
                            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <input
                                type="checkbox"
                                disabled={!canManageUsers}
                                checked={policyForm.providerLicenseConfirmed}
                                onChange={(e) =>
                                  setPolicyForm({ ...policyForm, providerLicenseConfirmed: e.target.checked })
                                }
                                style={{ width: "auto" }}
                              />
                              Commercial Provider Display Licence Confirmed (Still requires Env Key)
                            </label>
                            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <input
                                type="checkbox"
                                disabled={!canManageUsers}
                                checked={policyForm.cityAdjustment.enabled}
                                onChange={(e) =>
                                  setPolicyForm({
                                    ...policyForm,
                                    cityAdjustment: { ...policyForm.cityAdjustment, enabled: e.target.checked },
                                  })
                                }
                                style={{ width: "auto" }}
                              />
                              Enable Nagpur City Rate Adjustment
                            </label>
                            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <input
                                type="checkbox"
                                disabled={!canManageUsers}
                                checked={policyForm.wastagePolicy.enabled}
                                onChange={(e) =>
                                  setPolicyForm({
                                    ...policyForm,
                                    wastagePolicy: { ...policyForm.wastagePolicy, enabled: e.target.checked },
                                  })
                                }
                                style={{ width: "auto" }}
                              />
                              Allow Seller Wastage Components
                            </label>
                            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <input
                                type="checkbox"
                                disabled={!canManageUsers}
                                checked={policyForm.manualOverridePolicy.allowSellerManualPrice}
                                onChange={(e) =>
                                  setPolicyForm({
                                    ...policyForm,
                                    manualOverridePolicy: {
                                      ...policyForm.manualOverridePolicy,
                                      allowSellerManualPrice: e.target.checked,
                                    },
                                  })
                                }
                                style={{ width: "auto" }}
                              />
                              Allow Seller Fixed-Price Manual Overrides
                            </label>
                          </div>

                          <div className="form-field form-field--full">
                            <label htmlFor="pol-reason">Mandatory Audit Reason *</label>
                            <input
                              id="pol-reason"
                              required
                              minLength={3}
                              disabled={!canManageUsers}
                              placeholder="Document founder / tax / legal decision reference..."
                              value={policyReason}
                              onChange={(e) => setPolicyReason(e.target.value)}
                            />
                          </div>
                        </div>

                        <div className="form-actions" style={{ marginTop: 14 }}>
                          <button type="submit" className="button button--gold" disabled={!canManageUsers || submittingPolicy}>
                            <Save size={14} /> {submittingPolicy ? "Updating Policy..." : "Save Policy & Recalculate"}
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div>

                {/* Rate History Ledger */}
                <div className="panel" style={{ marginBottom: 0 }}>
                  <div className="panel-head">
                    <div>
                      <h2>Benchmark Gold Rate Ledger ({pricingDashboard.history.length})</h2>
                      <p>Active, fallback, superseded, and invalidated rate records with original weight unit auditability.</p>
                    </div>
                  </div>
                  {pricingDashboard.history.length === 0 ? (
                    <EmptyState title="No benchmark rates recorded yet" description="Use the Admin Manual Fallback form above to seed approved reference rates." />
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Metal &amp; Purity</th>
                            <th>Normalized ₹/g</th>
                            <th>Original Quote</th>
                            <th>Source &amp; Status</th>
                            <th>Effective Date &amp; Age</th>
                            <th>Notes</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pricingDashboard.history.map((r) => (
                            <tr key={r.id}>
                              <td>
                                <strong>
                                  {r.metalType.toUpperCase()} {r.purityCode}
                                </strong>
                                <div style={{ fontSize: 11, color: "var(--muted)" }}>{r.rateType}</div>
                              </td>
                              <td>
                                <strong style={{ color: "var(--gold-dark)" }}>
                                  {formatInrAmount(r.ratePerGram, r.currency)}/g
                                </strong>
                              </td>
                              <td>
                                {formatInrAmount(r.originalValue, r.currency)} / {r.originalUnit}
                              </td>
                              <td>
                                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                  <StatusBadge status={r.validationStatus} />
                                  {r.isManualFallback ? (
                                    <span className="badge badge--warning">Manual Fallback</span>
                                  ) : (
                                    <span className="badge badge--info">{r.providerCode}</span>
                                  )}
                                  {r.isHolidayOrWeekend && (
                                    <span className="badge badge--info">
                                      <Clock size={10} /> Carry-Forward
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>
                                <div>{niceDate(r.effectiveDate)}</div>
                                <span style={{ fontSize: 11, color: r.isStale ? "var(--red)" : "var(--muted)" }}>
                                  {r.freshnessLabel}
                                </span>
                              </td>
                              <td style={{ maxWidth: 260, fontSize: 11.5 }}>{r.notes || r.rejectionReason || "—"}</td>
                              <td>
                                {canManageUsers && r.validationStatus === "valid" && (
                                  <button
                                    type="button"
                                    className="button button--danger button--sm"
                                    onClick={() => {
                                      setInvalidatingRateId(r.id);
                                      setInvalidateReason("");
                                    }}
                                  >
                                    <Ban size={11} /> Invalidate
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* SECTION: PRODUCT TAXONOMY & TYPED ATTRIBUTES */}
        {section === "taxonomy" && (
          <AdminTaxonomyPanel
            workspace={taxonomyWorkspace}
            error={taxonomyWorkspaceError}
            onRefresh={refreshAll}
            showToast={showToast}
          />
        )}

        {/* SECTION: SHOP VERIFICATION */}
        {section === "verification" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Showroom Verification &amp; Governance ({filteredShops.length})</h2>
                <p>Review merchant onboarding applications and control marketplace visibility.</p>
              </div>
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() =>
                  exportRowsToCsv(
                    "aurivon_shops.csv",
                    ["ID", "Name", "Legal Name", "Locality", "Email", "Phone", "Verification", "Selling", "Active Branches", "Products"],
                    filteredShops.map((s) => [
                      s.id,
                      s.displayName,
                      s.legalName ?? "",
                      s.locality ?? "",
                      s.contactEmail ?? "",
                      s.contactPhone ?? "",
                      s.verificationStatus,
                      s.sellingStatus,
                      s.activeBranchCount,
                      s.productCount,
                    ])
                  )
                }
              >
                <Download size={13} /> Export CSV
              </button>
            </div>

            {!canVerifyShops && (
              <div className="inline-note" style={{ margin: 16 }}>
                Your role allows read inspection only. Verification mutations require{" "}
                <code>verification_admin</code> or <code>super_admin</code>.
              </div>
            )}

            <div className="panel-body" style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label className="search-field" style={{ flex: "1 1 240px", margin: 0 }}>
                <Search size={14} className="search-icon" />
                <input
                  placeholder="Search showroom name, locality, slug, or email..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>

              <select
                aria-label="Filter by verification status"
                className="select"
                value={shopStatusFilter}
                onChange={(e) => setShopStatusFilter(e.target.value)}
              >
                <option value="all">All Verification States</option>
                <option value="submitted">Submitted</option>
                <option value="under_review">Under Review</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>

            {shopsError ? (
              <ErrorState title="Could not load showrooms" message={shopsError} onRetry={() => void refreshAll()} />
            ) : filteredShops.length === 0 ? (
              <EmptyState title="No showrooms match your filter" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Showroom &amp; Legal Name</th>
                      <th>Locality &amp; Contact</th>
                      <th>Active Branches</th>
                      <th>Products</th>
                      <th>Verification</th>
                      <th>Selling</th>
                      <th>Submitted</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredShops.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong style={{ display: "block", fontSize: 13 }}>{s.displayName}</strong>
                          <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                            {s.legalName ? `${s.legalName} · ` : ""}/{s.slug}
                          </span>
                        </td>
                        <td>
                          <div>{s.locality || "Nagpur"}</div>
                          <span style={{ fontSize: 11, color: "var(--muted)" }}>
                            {[s.contactEmail, s.contactPhone].filter(Boolean).join(" · ") || "No contact listed"}
                          </span>
                        </td>
                        <td>
                          <span className={`badge badge--${s.branchEligible ? "success" : "warning"}`}>
                            {s.activeBranchCount} active
                          </span>
                        </td>
                        <td>{s.productCount}</td>
                        <td>
                          <StatusBadge status={s.verificationStatus} />
                        </td>
                        <td>
                          <StatusBadge status={s.sellingStatus} />
                        </td>
                        <td>{niceDate(s.createdAt)}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="button button--light button--sm"
                              onClick={() => setDossierShopId(s.id)}
                            >
                              <Eye size={12} /> Dossier &amp; KYC
                            </button>
                            {canVerifyShops && (
                              <>
                                <button
                                  type="button"
                                  className="button button--gold button--sm"
                                  onClick={() => openVerifyModal(s, "verified")}
                                >
                                  <Check size={12} /> Quick Verify
                                </button>
                                {s.verificationStatus === "verified" && (
                                  <button
                                    type="button"
                                    className="button button--danger button--sm"
                                    onClick={() => openVerifyModal(s, "suspended")}
                                  >
                                    <Ban size={12} /> Suspend
                                  </button>
                                )}
                              </>
                            )}
                            {s.sellingStatus === "active" && (
                              <Link href={`/shops/${s.slug}`} className="button button--quiet button--sm" title="View public profile">
                                <ExternalLink size={12} />
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SECTION: CATALOGUE MODERATION */}
        {section === "catalogue" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Platform Catalogue Moderation ({filteredProducts.length})</h2>
                <p>Inspect and moderate product visibility across all marketplace showrooms.</p>
              </div>
              {products.length > 0 && (
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() =>
                    exportRowsToCsv(
                      "aurivon_products_moderation.csv",
                      ["ID", "Title", "Showroom", "Category", "SKU", "Gross Weight", "Net Weight", "Status", "Stock Mode", "Availability", "Moderation Reason"],
                      filteredProducts.map((p) => [
                        p.id,
                        p.title,
                        p.shop.displayName,
                        p.category?.name ?? "",
                        p.sku ?? "",
                        p.grossWeight ?? "",
                        p.netWeight ?? "",
                        p.status,
                        p.stockMode,
                        p.availabilityStatus,
                        p.statusReason ?? "",
                      ])
                    )
                  }
                >
                  <Download size={13} /> Export CSV
                </button>
              )}
            </div>

            {productsError ? (
              <ErrorState
                title="Catalogue moderation unavailable for current role"
                message={productsError}
                onRetry={() => void refreshAll()}
              />
            ) : (
              <>
                <div className="panel-body" style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <label className="search-field" style={{ flex: "1 1 240px", margin: 0 }}>
                    <Search size={14} className="search-icon" />
                    <input
                      placeholder="Search product title, SKU, showroom, or category..."
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="Filter products by status"
                    className="select"
                    value={productStatusFilter}
                    onChange={(e) => setProductStatusFilter(e.target.value)}
                  >
                    <option value="all">All Lifecycle States</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="active">Published (Active)</option>
                    <option value="rejected">Rejected / Changes Requested</option>
                    <option value="inactive">Inactive (Paused)</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>

                {filteredProducts.length === 0 ? (
                  <EmptyState title="No products match your filters" />
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>Showroom</th>
                          <th>Weight</th>
                          <th>Availability</th>
                          <th>Status</th>
                          <th>Moderation</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredProducts.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <img
                                  src={p.primaryImage || PLACEHOLDER_JEWELLERY_IMAGE}
                                  alt={p.title}
                                  style={{
                                    width: 44,
                                    height: 44,
                                    objectFit: "cover",
                                    borderRadius: 6,
                                    border: "1px solid var(--line)",
                                  }}
                                />
                                <div>
                                  <strong style={{ display: "block", fontSize: 13 }}>{p.title}</strong>
                                  <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                    {p.category?.name || "Uncategorized"}
                                    {p.sku ? ` · ${p.sku}` : ""}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <strong>{p.shop.displayName}</strong>
                              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                                Selling: {p.shop.sellingStatus}
                              </div>
                            </td>
                            <td>{formatWeightGrams(p.grossWeight, p.netWeight)}</td>
                            <td>
                              <div style={{ display: "grid", gap: 4 }}>
                                <span className="badge badge--info">{formatAvailabilityLabel(p.availabilityStatus)}</span>
                                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                  {formatStockModeLabel(p.stockMode)}
                                </span>
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "grid", gap: 4 }}>
                                <StatusBadge status={p.status} label={formatProductStatusLabel(p.status)} />
                                {p.statusReason && (
                                  <span
                                    style={{
                                      fontSize: 10.5,
                                      color: p.status === "rejected" ? "var(--red)" : "var(--muted)",
                                      maxWidth: 200,
                                    }}
                                  >
                                    {p.statusReason}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="button button--gold button--sm"
                                  onClick={() => setDossierProductId(p.id)}
                                >
                                  <Eye size={12} /> Inspect &amp; Moderate
                                </button>
                                {canModerateProducts && (
                                  <button
                                    type="button"
                                    className="button button--light button--sm"
                                    onClick={() => openModerateProductModal(p)}
                                  >
                                    Quick Status
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* SECTION: ORDERS & FULFILMENT GOVERNANCE (Module 09) */}
        {section === "orders" && (
          <AdminOrdersPanel onToast={showToast} />
        )}

        {/* SECTION: NOTIFICATIONS & OUTBOX GOVERNANCE (Module 10) */}
        {section === "notifications" && (
          <AdminNotificationsPanel />
        )}

        {/* SECTION: SUBSCRIPTIONS & MONETISATION GOVERNANCE (Module 11) */}
        {section === "subscriptions" && (
          <AdminSubscriptionsPanel />
        )}

        {/* SECTION: ANALYTICS & BUSINESS INTELLIGENCE (Module 12) */}
        {section === "analytics" && (
          <div className="panel" style={{ padding: "24px" }}>
            <AdminAnalyticsPanel />
          </div>
        )}

        {/* SECTION: ENGAGEMENT GOVERNANCE CONSOLE (Module 07) */}
        {section === "enquiries" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Engagement &amp; Custom Jewellery Governance</h2>
                <p>
                  Read-only oversight of customer enquiries, custom briefs, immutable quotation chains, and flagged report moderation.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {engagementSubTab === "enquiries" && (
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() =>
                      exportRowsToCsv(
                        "aurivon_engagement_enquiries.csv",
                        [
                          "Reference",
                          "Showroom",
                          "Product / Custom Ref",
                          "Customer",
                          "Email",
                          "Type",
                          "Status",
                          "Assignee",
                          "Latest Quote",
                          "Message",
                          "Created",
                        ],
                        engWorkspace.items.map((e) => [
                          e.referenceNumber,
                          e.shopName,
                          e.productTitle || e.customRequestReferenceNumber || "",
                          e.customerName,
                          e.customerEmail,
                          e.enquiryType,
                          e.status,
                          e.assignedMemberName ?? "Unassigned",
                          e.latestQuotationNumber
                            ? `${e.latestQuotationNumber} (${e.latestQuotationEffectiveStatus})`
                            : "",
                          e.message,
                          e.createdAt,
                        ])
                      )
                    }
                  >
                    <Download size={13} /> Export Page CSV
                  </button>
                )}
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => {
                    if (engagementSubTab === "enquiries") void fetchEngagementEnquiries();
                    else if (engagementSubTab === "custom_requests") void fetchCustomRequests();
                    else void fetchEngagementReports();
                  }}
                >
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
            </div>

            {/* Sub-tab Navigation */}
            <div
              className="panel-body"
              style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 8, flexWrap: "wrap" }}
            >
              <button
                type="button"
                className={`button button--sm ${engagementSubTab === "enquiries" ? "button--gold" : "button--light"}`}
                onClick={() => setEngagementSubTab("enquiries")}
              >
                <ClipboardList size={13} /> Enquiries &amp; Quotations ({engWorkspace.totalCount})
              </button>
              <button
                type="button"
                className={`button button--sm ${engagementSubTab === "custom_requests" ? "button--gold" : "button--light"}`}
                onClick={() => {
                  setEngagementSubTab("custom_requests");
                  if (customReqWorkspace.items.length === 0) void fetchCustomRequests({ page: 1 });
                }}
              >
                <Sparkles size={13} /> Custom Requests ({customReqWorkspace.totalCount})
              </button>
              <button
                type="button"
                className={`button button--sm ${engagementSubTab === "reports" ? "button--gold" : "button--light"}`}
                onClick={() => {
                  setEngagementSubTab("reports");
                  if (reportsWorkspace.items.length === 0) void fetchEngagementReports({ page: 1 });
                }}
              >
                <Flag size={13} /> Flagged Reports Queue ({reportsWorkspace.totalCount})
              </button>
            </div>

            {/* SUBTAB 1: ENQUIRIES & READ-ONLY QUOTATION INSPECTOR */}
            {engagementSubTab === "enquiries" && (
              <>
                <div
                  className="panel-body"
                  style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
                >
                  <label className="search-field" style={{ flex: "1 1 220px", margin: 0 }}>
                    <Search size={14} className="search-icon" />
                    <input
                      placeholder="Search ENQ-, CRQ-, customer, showroom, or message..."
                      value={engSearch}
                      onChange={(e) => setEngSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void fetchEngagementEnquiries({ page: 1, search: engSearch });
                      }}
                    />
                  </label>
                  <select
                    aria-label="Filter enquiries by status"
                    className="select"
                    value={enquiryStatusFilter}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEnquiryStatusFilter(v);
                      void fetchEngagementEnquiries({ page: 1, status: v });
                    }}
                  >
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="in_review">In Review</option>
                    <option value="responded">Responded</option>
                    <option value="quoted">Quoted</option>
                    <option value="closed">Closed</option>
                  </select>
                  <select
                    aria-label="Filter enquiries by type"
                    className="select"
                    value={engTypeFilter}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEngTypeFilter(v);
                      void fetchEngagementEnquiries({ page: 1, enquiryType: v });
                    }}
                  >
                    <option value="all">All Types</option>
                    <option value="product_enquiry">Product Enquiries</option>
                    <option value="custom_design">Custom Design</option>
                  </select>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => void fetchEngagementEnquiries({ page: 1 })}
                  >
                    Apply
                  </button>
                </div>

                {enquiriesError ? (
                  <ErrorState title="Could not load enquiries" message={enquiriesError} onRetry={() => void fetchEngagementEnquiries()} />
                ) : engLoading ? (
                  <div className="panel-body">Loading platform enquiries...</div>
                ) : engWorkspace.items.length === 0 ? (
                  <EmptyState title="No platform enquiries match your filter" />
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Reference &amp; Customer</th>
                            <th>Showroom &amp; Brief</th>
                            <th>Message &amp; Photos</th>
                            <th>Status &amp; Assignee</th>
                            <th>Quotations (Read-Only)</th>
                            <th>Submitted</th>
                          </tr>
                        </thead>
                        <tbody>
                          {engWorkspace.items.map((e) => (
                            <tr key={e.id}>
                              <td>
                                <code style={{ fontSize: 11, fontWeight: 700, display: "block", marginBottom: 2 }}>
                                  {e.referenceNumber}
                                </code>
                                <strong style={{ display: "block" }}>{e.customerName}</strong>
                                <span style={{ fontSize: 11, color: "var(--muted)", display: "block" }}>
                                  {e.customerEmail}
                                </span>
                                {e.customerPhone && (
                                  <span style={{ fontSize: 11, color: "var(--muted)" }}>{e.customerPhone}</span>
                                )}
                              </td>
                              <td>
                                <strong>{e.shopName}</strong>
                                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                                  {e.productTitle || e.customRequestReferenceNumber || "Custom Consultation"}
                                </div>
                                <span className="badge badge--gold" style={{ marginTop: 4 }}>
                                  {e.enquiryType}
                                </span>
                              </td>
                              <td style={{ maxWidth: 320 }}>
                                <p style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>{e.message}</p>
                                {e.customRequestSummary && e.customRequestSummary.attachments.length > 0 && (
                                  <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                                    {e.customRequestSummary.attachments.map((att) => (
                                      <a
                                        key={att.id}
                                        href={att.retrievalPath}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={att.originalFileName}
                                      >
                                        <img
                                          src={att.retrievalPath}
                                          alt={att.caption || att.originalFileName}
                                          style={{
                                            width: 42,
                                            height: 42,
                                            objectFit: "cover",
                                            borderRadius: 4,
                                            border: "1px solid var(--line)",
                                          }}
                                        />
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td>
                                <StatusBadge status={e.status} />
                                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                                  {e.assignedMemberName ? `Assignee: ${e.assignedMemberName}` : "Unassigned"}
                                </div>
                                {e.internalNoteCount > 0 && (
                                  <div style={{ fontSize: 11, color: "var(--muted)" }}>
                                    <Lock size={10} /> {e.internalNoteCount} seller note(s)
                                  </div>
                                )}
                              </td>
                              <td>
                                {e.quotationCount > 0 ? (
                                  <div style={{ display: "grid", gap: 4 }}>
                                    <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                                      {e.latestQuotationNumber} ({e.quotationCount} ver.)
                                    </span>
                                    <span style={{ fontSize: 11, color: "var(--muted)" }}>
                                      {e.latestQuotationEffectiveStatus} ·{" "}
                                      {e.latestQuotationTotal
                                        ? formatInrAmount(e.latestQuotationTotal, "INR")
                                        : "—"}
                                    </span>
                                    <button
                                      type="button"
                                      className="button button--light button--sm"
                                      disabled={quotationChainLoading}
                                      onClick={() => void openQuotationChainModal(e.id)}
                                    >
                                      <Eye size={12} /> Inspect Chain
                                    </button>
                                  </div>
                                ) : (
                                  <span style={{ fontSize: 11.5, color: "var(--muted)" }}>No quotes yet</span>
                                )}
                              </td>
                              <td>{niceDate(e.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {engWorkspace.totalPages > 1 && (
                      <div
                        style={{
                          padding: "12px 16px",
                          borderTop: "1px solid var(--line)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ color: "var(--muted)" }}>
                          Page {engWorkspace.page} of {engWorkspace.totalPages} ({engWorkspace.totalCount} total)
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            disabled={engWorkspace.page <= 1 || engLoading}
                            onClick={() => void fetchEngagementEnquiries({ page: engWorkspace.page - 1 })}
                          >
                            <ChevronLeft size={13} /> Previous
                          </button>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            disabled={engWorkspace.page >= engWorkspace.totalPages || engLoading}
                            onClick={() => void fetchEngagementEnquiries({ page: engWorkspace.page + 1 })}
                          >
                            Next <ChevronRight size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {/* SUBTAB 2: CUSTOM JEWELLERY REQUESTS */}
            {engagementSubTab === "custom_requests" && (
              <>
                <div
                  className="panel-body"
                  style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
                >
                  <label className="search-field" style={{ flex: "1 1 240px", margin: 0 }}>
                    <Search size={14} className="search-icon" />
                    <input
                      placeholder="Search CRQ-, customer, metal, or brief description..."
                      value={customReqSearch}
                      onChange={(e) => setCustomReqSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void fetchCustomRequests({ page: 1, search: customReqSearch });
                      }}
                    />
                  </label>
                  <select
                    aria-label="Filter custom requests by status"
                    className="select"
                    value={customReqStatusFilter}
                    onChange={(e) => {
                      const v = e.target.value;
                      setCustomReqStatusFilter(v);
                      void fetchCustomRequests({ page: 1, status: v });
                    }}
                  >
                    <option value="all">All Statuses</option>
                    <option value="draft">Draft</option>
                    <option value="submitted">Submitted</option>
                    <option value="under_review">Under Review</option>
                    <option value="quotation_sent">Quotation Sent</option>
                    <option value="revision_requested">Revision Requested</option>
                    <option value="accepted">Accepted</option>
                    <option value="declined">Declined</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                  <button
                    type="button"
                    className="button button--light button--sm"
                    onClick={() => void fetchCustomRequests({ page: 1 })}
                  >
                    Apply
                  </button>
                </div>

                {customReqLoading ? (
                  <div className="panel-body">Loading custom jewellery requests...</div>
                ) : customReqWorkspace.items.length === 0 ? (
                  <EmptyState title="No custom jewellery requests match your filter" />
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Reference &amp; Customer</th>
                            <th>Design Brief &amp; Taxonomy</th>
                            <th>Reference Images</th>
                            <th>Showroom Routing</th>
                            <th>Status</th>
                            <th>Created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {customReqWorkspace.items.map((cr) => (
                            <tr key={cr.id}>
                              <td>
                                <code style={{ fontSize: 11, fontWeight: 700, display: "block", marginBottom: 2 }}>
                                  {cr.referenceNumber}
                                </code>
                                <strong style={{ display: "block" }}>{cr.customerName || "Customer"}</strong>
                                {cr.customerEmail && (
                                  <span style={{ fontSize: 11, color: "var(--muted)" }}>{cr.customerEmail}</span>
                                )}
                              </td>
                              <td style={{ maxWidth: 340 }}>
                                <div style={{ fontSize: 11.5, fontWeight: 600 }}>
                                  {[cr.categoryName, cr.subcategoryName, cr.productTypeName, cr.jewelleryType]
                                    .filter(Boolean)
                                    .join(" › ") || "Bespoke Jewellery Brief"}
                                  {cr.isPartial && (
                                    <span className="badge badge--warning" style={{ marginLeft: 6, fontSize: 10 }}>
                                      Exploratory Brief
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                                  {[
                                    cr.metalPreference,
                                    cr.purityPreference,
                                    cr.stonePreference,
                                    cr.approxWeightGrams ? `~${cr.approxWeightGrams}g` : null,
                                    cr.budgetLabel,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                                <p style={{ margin: "4px 0 0", fontSize: 12, whiteSpace: "pre-wrap" }}>
                                  {cr.designDescription}
                                </p>
                              </td>
                              <td>
                                {cr.attachments.length === 0 ? (
                                  <span style={{ fontSize: 11.5, color: "var(--muted)" }}>None</span>
                                ) : (
                                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                    {cr.attachments.map((att) => (
                                      <a
                                        key={att.id}
                                        href={att.retrievalPath}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={att.originalFileName}
                                      >
                                        <img
                                          src={att.retrievalPath}
                                          alt={att.caption || att.originalFileName}
                                          style={{
                                            width: 44,
                                            height: 44,
                                            objectFit: "cover",
                                            borderRadius: 4,
                                            border: "1px solid var(--line)",
                                          }}
                                        />
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td>
                                {cr.linkedEnquiries.length === 0 ? (
                                  <span style={{ fontSize: 11.5, color: "var(--muted)" }}>Not routed yet</span>
                                ) : (
                                  <div style={{ display: "grid", gap: 4 }}>
                                    {cr.linkedEnquiries.map((le) => (
                                      <div key={le.id} style={{ fontSize: 11.5 }}>
                                        <strong>{le.shopName}</strong> (<code>{le.referenceNumber}</code> · {le.status})
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td>
                                <StatusBadge status={cr.status} />
                              </td>
                              <td>{niceDate(cr.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {customReqWorkspace.totalPages > 1 && (
                      <div
                        style={{
                          padding: "12px 16px",
                          borderTop: "1px solid var(--line)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ color: "var(--muted)" }}>
                          Page {customReqWorkspace.page} of {customReqWorkspace.totalPages} ({customReqWorkspace.totalCount} total)
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            disabled={customReqWorkspace.page <= 1 || customReqLoading}
                            onClick={() => void fetchCustomRequests({ page: customReqWorkspace.page - 1 })}
                          >
                            <ChevronLeft size={13} /> Previous
                          </button>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            disabled={customReqWorkspace.page >= customReqWorkspace.totalPages || customReqLoading}
                            onClick={() => void fetchCustomRequests({ page: customReqWorkspace.page + 1 })}
                          >
                            Next <ChevronRight size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {/* SUBTAB 3: FLAGGED ENGAGEMENT REPORTS MODERATION QUEUE */}
            {engagementSubTab === "reports" && (
              <>
                <div
                  className="panel-body"
                  style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
                >
                  <select
                    aria-label="Filter engagement reports by status"
                    className="select"
                    value={reportStatusFilter}
                    onChange={(e) => {
                      const v = e.target.value;
                      setReportStatusFilter(v);
                      void fetchEngagementReports({ page: 1, status: v });
                    }}
                  >
                    <option value="all">All Report States</option>
                    <option value="open">Open / New</option>
                    <option value="under_review">Under Review</option>
                    <option value="resolved">Resolved</option>
                    <option value="dismissed">Dismissed</option>
                  </select>
                </div>

                {reportsLoading ? (
                  <div className="panel-body">Loading flagged engagement reports...</div>
                ) : reportsWorkspace.items.length === 0 ? (
                  <EmptyState title="No flagged engagement reports in queue" />
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Reporter &amp; Target</th>
                            <th>Reason &amp; Details</th>
                            <th>Status &amp; Review</th>
                            <th>Submitted</th>
                            <th>Moderation</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reportsWorkspace.items.map((rep) => (
                            <tr key={rep.id}>
                              <td>
                                <strong style={{ display: "block" }}>{rep.reporterName || "Platform User"}</strong>
                                <span style={{ fontSize: 11, color: "var(--muted)", display: "block" }}>
                                  Role: {rep.reporterRole}
                                  {rep.reporterEmail ? ` · ${rep.reporterEmail}` : ""}
                                </span>
                                <div style={{ fontSize: 11, marginTop: 4 }}>
                                  {rep.enquiryReferenceNumber && <code>{rep.enquiryReferenceNumber}</code>}
                                  {rep.customRequestReferenceNumber && (
                                    <code style={{ marginLeft: 4 }}>{rep.customRequestReferenceNumber}</code>
                                  )}
                                  {rep.shopName && (
                                    <span style={{ color: "var(--muted)", display: "block" }}>{rep.shopName}</span>
                                  )}
                                  {((rep.shopRepeatReportCount ?? 0) >= 2 || (rep.reporterRepeatReportCount ?? 0) >= 2) && (
                                    <span
                                      className="badge badge--danger"
                                      style={{ marginTop: 4, display: "inline-block" }}
                                    >
                                      Repeat reports: {rep.shopRepeatReportCount ?? 0} showroom ·{" "}
                                      {rep.reporterRepeatReportCount ?? 0} reporter
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td style={{ maxWidth: 340 }}>
                                <span className="badge badge--warning" style={{ marginBottom: 4 }}>
                                  {rep.reasonCategory}
                                </span>
                                <p style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>{rep.details}</p>
                                {rep.adminNotes && (
                                  <div style={{ marginTop: 6, fontSize: 11, color: "var(--muted)" }}>
                                    <strong>Admin Note:</strong> {rep.adminNotes}
                                    {rep.resolutionAction ? ` (${rep.resolutionAction})` : ""}
                                  </div>
                                )}
                              </td>
                              <td>
                                <StatusBadge status={rep.status} />
                                {rep.assignedAdminName && (
                                  <div style={{ fontSize: 11, color: "var(--gold-dark)", marginTop: 4 }}>
                                    Assigned: {rep.assignedAdminName}
                                  </div>
                                )}
                                {rep.reviewerName && (
                                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                                    Reviewed by {rep.reviewerName}
                                  </div>
                                )}
                              </td>
                              <td>{niceDate(rep.createdAt)}</td>
                              <td>
                                <div style={{ display: "grid", gap: 6 }}>
                                  {canModerateProducts && (
                                    <>
                                      <button
                                        type="button"
                                        className="button button--light button--sm"
                                        onClick={() => openReportModerationModal(rep)}
                                      >
                                        Review &amp; Moderate
                                      </button>
                                      <select
                                        aria-label="Assign administrator to report"
                                        className="select"
                                        style={{ fontSize: 11, padding: "4px 6px" }}
                                        disabled={assigningReportId === rep.id}
                                        value={rep.assignedAdminId ?? ""}
                                        onFocus={() => void ensureAssignableAdminsLoaded()}
                                        onChange={(e) =>
                                          void handleAssignReport(rep.id, e.target.value || null)
                                        }
                                      >
                                        <option value="">
                                          {rep.assignedAdminName ? rep.assignedAdminName : "Unassigned"}
                                        </option>
                                        {assignableAdmins.map((adm) => (
                                          <option key={adm.id} value={adm.id}>
                                            {adm.displayName} ({adm.roles[0]})
                                          </option>
                                        ))}
                                      </select>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {reportsWorkspace.totalPages > 1 && (
                      <div
                        style={{
                          padding: "12px 16px",
                          borderTop: "1px solid var(--line)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ color: "var(--muted)" }}>
                          Page {reportsWorkspace.page} of {reportsWorkspace.totalPages} ({reportsWorkspace.totalCount} total)
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            disabled={reportsWorkspace.page <= 1 || reportsLoading}
                            onClick={() => void fetchEngagementReports({ page: reportsWorkspace.page - 1 })}
                          >
                            <ChevronLeft size={13} /> Previous
                          </button>
                          <button
                            type="button"
                            className="button button--light button--sm"
                            disabled={reportsWorkspace.page >= reportsWorkspace.totalPages || reportsLoading}
                            onClick={() => void fetchEngagementReports({ page: reportsWorkspace.page + 1 })}
                          >
                            Next <ChevronRight size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* SECTION: USERS */}
        {section === "users" && (
          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Registered Accounts &amp; Memberships ({filteredUsers.length})</h2>
                <p>Inspect user account statuses, shop memberships, and granted platform roles.</p>
              </div>
              <button
                type="button"
                className="button button--light button--sm"
                onClick={() =>
                  exportRowsToCsv(
                    "aurivon_users.csv",
                    ["ID", "Name", "Email", "Phone", "Status", "Platform Roles", "Shops"],
                    filteredUsers.map((u) => [
                      u.id,
                      u.displayName ?? "",
                      u.email ?? "",
                      u.phone ?? "",
                      u.accountStatus,
                      u.platformRoles.join("; "),
                      u.shopMemberships.map((m) => `${m.shopName} (${m.role})`).join("; "),
                    ])
                  )
                }
              >
                <Download size={13} /> Export CSV
              </button>
            </div>

            {!canManageUsers && (
              <div className="inline-note" style={{ margin: 16 }}>
                Read-only directory view. Account suspension/activation requires <code>super_admin</code> authority.
              </div>
            )}

            <div className="panel-body" style={{ borderBottom: "1px solid var(--line)", display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label className="search-field" style={{ flex: "1 1 240px", margin: 0 }}>
                <Search size={14} className="search-icon" />
                <input
                  placeholder="Search user name, email, phone, or ID..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <select
                aria-label="Filter user accounts"
                className="select"
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value)}
              >
                <option value="all">All Users</option>
                <option value="active">Active Accounts</option>
                <option value="suspended">Suspended Accounts</option>
                <option value="seller">Jeweller Memberships</option>
                <option value="admin">Platform Admins</option>
              </select>
            </div>

            {usersError ? (
              <ErrorState title="Could not load user directory" message={usersError} onRetry={() => void refreshAll()} />
            ) : filteredUsers.length === 0 ? (
              <EmptyState title="No users match your filter" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Roles &amp; Memberships</th>
                      <th>Account Status</th>
                      <th>Joined</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <strong style={{ display: "block" }}>{u.displayName || "Unnamed Account"}</strong>
                          <span style={{ fontSize: 11.5, color: "var(--muted)", display: "block" }}>
                            {u.email || u.phone || u.id}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            {u.platformRoles.map((r) => (
                              <span key={r} className="badge badge--info">
                                {r}
                              </span>
                            ))}
                            {u.shopMemberships.map((m) => (
                              <span key={m.shopId} className="badge badge--gold">
                                {m.shopName} ({m.role})
                              </span>
                            ))}
                            {u.platformRoles.length === 0 && u.shopMemberships.length === 0 && (
                              <span className="badge">customer</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={u.accountStatus} />
                        </td>
                        <td>{niceDate(u.createdAt)}</td>
                        <td>
                          {canManageUsers && u.id !== user.id ? (
                            <button
                              type="button"
                              className={`button button--sm ${
                                u.accountStatus === "active" ? "button--danger" : "button--gold"
                              }`}
                              onClick={() => openUserStatusModal(u)}
                            >
                              {u.accountStatus === "active" ? (
                                <>
                                  <Ban size={12} /> Suspend
                                </>
                              ) : (
                                <>
                                  <UserCheck size={12} /> Activate
                                </>
                              )}
                            </button>
                          ) : u.id === user.id ? (
                            <span style={{ fontSize: 11, color: "var(--muted)" }}>Current Session</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SECTION: CUSTOMER MANAGEMENT (Module 08) */}
        {section === "customers" && (
          <AdminAccountsPanel
            mode="customers"
            currentAdminId={user.id}
            onToast={(msg, tone) => showToast(msg, tone)}
            onMutated={() => refreshAll()}
          />
        )}

        {/* SECTION: SELLER & TEAM MANAGEMENT (Module 08) */}
        {section === "sellers" && (
          <AdminAccountsPanel
            mode="sellers"
            currentAdminId={user.id}
            onToast={(msg, tone) => showToast(msg, tone)}
            onMutated={() => refreshAll()}
          />
        )}

        {/* SECTION: CONTENT MODERATION (Module 08) */}
        {section === "content" && (
          <AdminContentModerationPanel
            onToast={(msg, tone) => showToast(msg, tone)}
            onMutated={() => refreshAll()}
          />
        )}

        {/* SECTION: PLATFORM SETTINGS & RBAC MATRIX (Module 08) */}
        {section === "settings" && (
          <AdminPlatformSettingsPanel
            onToast={(msg, tone) => showToast(msg, tone)}
            onMutated={() => refreshAll()}
          />
        )}

        {/* SECTION: PAYMENTS & REFUNDS */}
        {section === "payments" && (
          <AdminPaymentsRefundsPanel onToast={(msg, tone) => showToast(msg, tone)} />
        )}

        {/* SECTION: COLLECTION & HOME DELIVERY SHIPMENTS */}
        {section === "shipments" && (
          <AdminShipmentsPanel onToast={(msg, tone) => showToast(msg, tone)} />
        )}

        {/* SECTION: ROLES, PERMISSIONS & SECURITY MONITORING */}
        {section === "departments" && (
          <AdminFounderDepartmentsPanel
            initialWorkspace={initialDepartmentsWorkspace}
            initialError={initialDepartmentsWorkspaceError}
            onNavigateSection={(sec) => navigateSection(sec as AdminSection)}
            onToast={(msg, tone) => showToast(msg, tone)}
          />
        )}

        {section === "security" && (
          <AdminSecurityRolesPanel onToast={(msg, tone) => showToast(msg, tone)} />
        )}

        {/* SECTION: AUDIT LOG (Upgraded Module 08 Paginated Explorer) */}
        {section === "audit" && (
          <AdminAuditExplorerPanel onToast={(msg, tone) => showToast(msg, tone)} />
        )}
      </section>

      {/* MODAL: VERIFY SHOP */}
      {verifyingShop && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setVerifyingShop(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="verify-modal-title">
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Showroom Verification Review</div>
                <h2 id="verify-modal-title">{verifyingShop.displayName}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setVerifyingShop(null)}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSubmitVerify}>
              <div
                style={{
                  background: verifyingShop.branchEligible ? "var(--paper-2)" : "#fbf3df",
                  border: `1px solid ${verifyingShop.branchEligible ? "var(--line)" : "var(--gold)"}`,
                  borderRadius: "var(--radius)",
                  padding: "10px 12px",
                  marginBottom: 14,
                  fontSize: 12,
                }}
              >
                <strong>Branch Readiness Check:</strong>{" "}
                {verifyingShop.activeBranchCount} active physical branch
                {verifyingShop.activeBranchCount === 1 ? "" : "es"}.{" "}
                {!verifyingShop.branchEligible && verifyNextStatus === "verified" && (
                  <div style={{ marginTop: 6 }}>
                    <span style={{ color: "var(--gold-dark)", display: "block" }}>
                      Normally, activation requires at least 1 active physical branch configured in the Jeweller Portal.
                    </span>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                        marginTop: 8,
                        cursor: "pointer",
                        fontWeight: 600,
                        color: "var(--ink)",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={allowWithoutBranch}
                        onChange={(e) => setAllowWithoutBranch(e.target.checked)}
                        style={{ marginTop: 2 }}
                      />
                      <span>
                        Admin Override: Allow verification &amp; selling with 0 active physical branches (demo or online-only profile)
                      </span>
                    </label>
                  </div>
                )}
              </div>

              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="v-status">Target Verification Status *</label>
                  <select
                    id="v-status"
                    value={verifyNextStatus}
                    onChange={(e) =>
                      setVerifyNextStatus(
                        e.target.value as "verified" | "under_review" | "rejected" | "suspended"
                      )
                    }
                  >
                    <option value="verified">Verified (Activates public showroom &amp; discovery)</option>
                    <option value="under_review">Under Review (Selling remains pending)</option>
                    <option value="rejected">Rejected (Suspended from marketplace)</option>
                    <option value="suspended">Suspended (Paused from marketplace)</option>
                  </select>
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="v-reason">Mandatory Audit Reason *</label>
                  <textarea
                    id="v-reason"
                    required
                    minLength={3}
                    rows={3}
                    placeholder="Record why verification status is being changed..."
                    value={verifyReason}
                    onChange={(e) => setVerifyReason(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="button button--quiet" onClick={() => setVerifyingShop(null)}>
                  Cancel
                </button>
                <button type="submit" className="button button--gold" disabled={submittingVerify}>
                  <Check size={14} /> {submittingVerify ? "Saving..." : "Commit Verification Status"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MODERATE PRODUCT */}
      {moderatingProduct && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModeratingProduct(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="mod-prod-title">
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Catalogue Moderation</div>
                <h2 id="mod-prod-title">{moderatingProduct.title}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setModeratingProduct(null)}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSubmitProductModeration}>
              {moderatingProduct.statusReason && (
                <div className="inline-note" style={{ marginBottom: 12, fontSize: 12 }}>
                  <strong>Latest Status Note ({formatProductStatusLabel(moderatingProduct.status)}):</strong>{" "}
                  {moderatingProduct.statusReason}
                </div>
              )}
              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="m-status">Lifecycle Visibility Status *</label>
                  <select
                    id="m-status"
                    value={moderateNextStatus}
                    onChange={(e) => setModerateNextStatus(e.target.value as ProductStatus)}
                  >
                    <option value="active">Published / Active (Visible if showroom is active)</option>
                    <option value="pending_review">Pending Review (Awaiting moderation sign-off)</option>
                    <option value="rejected">Rejected / Changes Requested (Mandatory reason required)</option>
                    <option value="inactive">Inactive / Paused (Hidden temporarily)</option>
                    <option value="draft">Draft (Returned to seller draft workspace)</option>
                    <option value="archived">Archived (Removed from active discovery; history preserved)</option>
                  </select>
                </div>
                <div className="form-field form-field--full">
                  <label htmlFor="m-reason">
                    {moderateNextStatus === "rejected"
                      ? "Mandatory Rejection Reason *"
                      : "Moderation Audit Note (Optional)"}
                  </label>
                  <textarea
                    id="m-reason"
                    rows={3}
                    required={moderateNextStatus === "rejected"}
                    minLength={moderateNextStatus === "rejected" ? 3 : undefined}
                    maxLength={500}
                    placeholder={
                      moderateNextStatus === "rejected"
                        ? "Explain clearly why this listing is rejected or what the jeweller must fix (min 3 characters)..."
                        : "Optional reason or note for moderation audit trail..."
                    }
                    value={moderateReason}
                    onChange={(e) => setModerateReason(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="button button--quiet" onClick={() => setModeratingProduct(null)}>
                  Cancel
                </button>
                <button type="submit" className="button button--gold" disabled={submittingModerate}>
                  <Check size={14} /> {submittingModerate ? "Saving..." : "Save Moderation Decision"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: USER ACCOUNT STATUS */}
      {moderatingUser && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModeratingUser(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="mod-user-title">
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">User Governance</div>
                <h2 id="mod-user-title">{moderatingUser.displayName || moderatingUser.email || moderatingUser.id}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setModeratingUser(null)}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSubmitUserStatus}>
              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="u-status">Account Status *</label>
                  <select
                    id="u-status"
                    value={userNextStatus}
                    onChange={(e) => setUserNextStatus(e.target.value as "active" | "suspended")}
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended (Fail-closed access denial)</option>
                  </select>
                </div>

                <div className="form-field form-field--full">
                  <label htmlFor="u-reason">Mandatory Audit Reason *</label>
                  <textarea
                    id="u-reason"
                    required
                    minLength={3}
                    rows={3}
                    placeholder="Reason for suspending or reactivating account..."
                    value={userActionReason}
                    onChange={(e) => setUserActionReason(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="button button--quiet" onClick={() => setModeratingUser(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`button ${userNextStatus === "suspended" ? "button--danger" : "button--gold"}`}
                  disabled={submittingUserStatus}
                >
                  {submittingUserStatus ? "Updating..." : "Update Account Status"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: INVALIDATE BENCHMARK RATE */}
      {invalidatingRateId && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInvalidatingRateId(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="inv-rate-title">
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Rate Governance</div>
                <h2 id="inv-rate-title">Invalidate Benchmark Rate Record</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setInvalidatingRateId(null)}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>
            <form onSubmit={handleConfirmInvalidateRate}>
              <div className="form-field form-field--full">
                <label htmlFor="inv-rate-reason">Mandatory Audit Reason *</label>
                <textarea
                  id="inv-rate-reason"
                  required
                  minLength={3}
                  rows={3}
                  placeholder="Explain why this rate record is being marked invalid (existing quotations remain unaffected; dynamic product snapshots recalculate)..."
                  value={invalidateReason}
                  onChange={(e) => setInvalidateReason(e.target.value)}
                />
              </div>
              <div className="form-actions" style={{ marginTop: 14 }}>
                <button type="button" className="button button--quiet" onClick={() => setInvalidatingRateId(null)}>
                  Cancel
                </button>
                <button type="submit" className="button button--danger" disabled={submittingInvalidate}>
                  {submittingInvalidate ? "Invalidating..." : "Confirm Invalidation & Recalculate"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: READ-ONLY QUOTATION VERSION CHAIN INSPECTOR */}
      {quotationChainResult && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuotationChainResult(null);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-quote-chain-title"
            style={{ width: "min(780px, 100%)" }}
          >
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">
                  Read-Only Governance Snapshot · {quotationChainResult.enquiryReferenceNumber}
                </div>
                <h2 id="admin-quote-chain-title">
                  Quotation Chain · {quotationChainResult.shopName}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setQuotationChainResult(null)}
                aria-label="Close quotation chain modal"
              >
                <X size={17} />
              </button>
            </div>

            <div className="inline-note" style={{ marginBottom: 14, fontSize: 12 }}>
              <Lock size={13} /> <strong>Strict Read-Only Policy:</strong> {quotationChainResult.readOnlyGovernanceNotice}
            </div>

            {quotationChainResult.quotations.length === 0 ? (
              <EmptyState title="No quotation versions issued for this enquiry" />
            ) : (
              <div style={{ display: "grid", gap: 10, maxHeight: 420, overflowY: "auto" }}>
                {quotationChainResult.quotations.map((q) => (
                  <div
                    key={q.id}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                      padding: "12px 14px",
                      background: "var(--paper-2)",
                      display: "grid",
                      gap: 6,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <strong>
                          {q.quotationNumber} v{q.versionNumber}
                        </strong>{" "}
                        <StatusBadge status={q.effectiveStatus} />
                        <span style={{ color: "var(--muted)", marginLeft: 8 }}>
                          Mode: <code>{q.pricingMode}</code>
                        </span>
                      </div>
                      <strong style={{ fontSize: 14 }}>
                        {formatInrAmount(q.adjustedTotal, q.currency)}
                      </strong>
                    </div>
                    <div style={{ color: "var(--muted)" }}>
                      Calculated: {formatInrAmount(q.calculatedTotal, q.currency)} (Pre-Tax{" "}
                      {formatInrAmount(q.calculatedPreTax, q.currency)} + Tax{" "}
                      {formatInrAmount(q.calculatedTax, q.currency)}) · Delta:{" "}
                      {q.adjustmentDelta}
                      {q.adjustmentReason ? ` · Reason: ${q.adjustmentReason}` : ""}
                    </div>
                    <div style={{ color: "var(--muted)" }}>
                      Issued: {niceDate(q.issuedAt)} · Valid Until: {niceDate(q.validUntil)}
                      {q.acceptedAt ? ` · Accepted: ${niceDate(q.acceptedAt)}` : ""}
                      {q.declinedAt ? ` · Declined: ${niceDate(q.declinedAt)}` : ""}
                      {q.withdrawnAt ? ` · Withdrawn: ${niceDate(q.withdrawnAt)}` : ""}
                    </div>
                    {q.customerResponseMessage && (
                      <div style={{ background: "var(--paper)", padding: "6px 8px", borderRadius: 4 }}>
                        <strong>Customer Response:</strong> {q.customerResponseMessage}
                      </div>
                    )}
                    {q.sellerNotes && (
                      <div>
                        <strong>Seller Terms:</strong> {q.sellerNotes}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: MODERATE FLAGGED ENGAGEMENT REPORT */}
      {moderatingReport && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModeratingReport(null);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="mod-rep-title">
            <div className="modal-header">
              <div>
                <div className="hero-eyebrow">Engagement Governance Review</div>
                <h2 id="mod-rep-title">Moderate Flagged Report ({moderatingReport.reasonCategory})</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setModeratingReport(null)}
                aria-label="Close moderation modal"
              >
                <X size={17} />
              </button>
            </div>

            <div
              style={{
                background: "var(--paper-2)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
                padding: "10px 12px",
                marginBottom: 14,
                fontSize: 12,
              }}
            >
              <div>
                <strong>Reported By:</strong> {moderatingReport.reporterName || "User"} (
                {moderatingReport.reporterRole})
              </div>
              {moderatingReport.shopName && (
                <div>
                  <strong>Showroom:</strong> {moderatingReport.shopName}
                </div>
              )}
              <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{moderatingReport.details}</p>
            </div>

            <form onSubmit={handleSubmitReportModeration}>
              <div className="form-grid">
                <div className="form-field form-field--full">
                  <label htmlFor="rep-status">Moderation Status *</label>
                  <select
                    id="rep-status"
                    value={reportNextStatus}
                    onChange={(e) =>
                      setReportNextStatus(e.target.value as "under_review" | "resolved" | "dismissed")
                    }
                  >
                    <option value="under_review">Under Review</option>
                    <option value="resolved">Resolved (Action Taken)</option>
                    <option value="dismissed">Dismissed (No Violation)</option>
                  </select>
                </div>
                <div className="form-field form-field--full">
                  <label htmlFor="rep-action">Resolution Action Code / Summary (Optional)</label>
                  <input
                    id="rep-action"
                    maxLength={200}
                    placeholder="e.g. warned_account, cleared_spam_flag, verified_dispute"
                    value={reportResolutionAction}
                    onChange={(e) => setReportResolutionAction(e.target.value)}
                  />
                </div>
                <div className="form-field form-field--full">
                  <label htmlFor="rep-notes">Mandatory Governance Audit Notes *</label>
                  <textarea
                    id="rep-notes"
                    required
                    minLength={3}
                    rows={3}
                    placeholder="Record investigation findings and moderation decision (written to immutable audit log)..."
                    value={reportAdminNotes}
                    onChange={(e) => setReportAdminNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-actions" style={{ marginTop: 14 }}>
                <button type="button" className="button button--quiet" onClick={() => setModeratingReport(null)}>
                  Cancel
                </button>
                <button type="submit" className="button button--gold" disabled={submittingReportReview}>
                  <Check size={14} /> {submittingReportReview ? "Saving..." : "Commit Governance Decision"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Module 08 Showroom Governance Dossier & KYC Modal */}
      {dossierShopId && (
        <AdminShowroomDetailModal
          shopId={dossierShopId}
          onClose={() => setDossierShopId(null)}
          onUpdated={async (msg) => {
            showToast(msg, "success");
            await refreshAll();
          }}
        />
      )}

      {/* Module 08 Product Moderation Dossier Modal */}
      {dossierProductId && (
        <AdminProductDetailModal
          productId={dossierProductId}
          onClose={() => setDossierProductId(null)}
          onUpdated={async (msg) => {
            showToast(msg, "success");
            await refreshAll();
          }}
        />
      )}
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
  const kind =
    /active|verified|quoted|valid/i.test(status) && !/invalid|inactive/i.test(status)
      ? "success"
      : /archived|rejected|suspend|closed|invalid/i.test(status)
      ? "danger"
      : /pending|draft|submitted|under_review|in_review|stale|superseded/i.test(status)
      ? "warning"
      : "info";
  return <span className={`badge badge--${kind}`}>{label || status}</span>;
}
