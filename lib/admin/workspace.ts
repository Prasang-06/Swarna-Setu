import "server-only";
import type { PortalType } from "@/actions/auth";
import { validateAdminAccess, validateCustomerAccess, validateSellerAccess } from "@/lib/auth/guards";
import type { AppSession } from "@/lib/auth/session";
import {
  getAdminDashboardSummaryAction,
  listAdminAuditLogsAction,
  listAdminCustomRequestsAction,
  listAdminEngagementReportsAction,
  listAdminEngagementWorkspaceAction,
  listAdminEnquiriesAction,
  listAdminProductsAction,
  listAdminShopsAction,
  listAdminUsersAction,
} from "@/actions/admin";
import { getAdminGoldRateDashboardAction } from "@/actions/pricing";
import { getAdminTaxonomyWorkspaceAction } from "@/actions/taxonomy";
import { getFounderDepartmentsWorkspaceAction } from "@/actions/founder";
import { resolveFounderIdentity } from "@/lib/admin/founder-authority";

/**
 * Shared server-side workspace loader for both `/admin` and `/admin/dashboard`
 * so both administrative routes load identical governance data.
 */
export async function loadAdminDashboardWorkspace(session: AppSession) {
  const availablePortals: PortalType[] = [];
  if (validateCustomerAccess(session).allowed) availablePortals.push("customer");
  if (validateSellerAccess(session).allowed) availablePortals.push("seller");
  if (validateAdminAccess(session).allowed) availablePortals.push("admin");

  const [
    summaryRes,
    shopsRes,
    productsRes,
    enquiriesRes,
    logsRes,
    usersRes,
    pricingRes,
    taxRes,
    engWorkRes,
    customReqRes,
    reportsRes,
    departmentsRes,
  ] = await Promise.all([
    getAdminDashboardSummaryAction(),
    listAdminShopsAction(),
    listAdminProductsAction(),
    listAdminEnquiriesAction(),
    listAdminAuditLogsAction(100),
    listAdminUsersAction(),
    getAdminGoldRateDashboardAction(),
    getAdminTaxonomyWorkspaceAction(),
    listAdminEngagementWorkspaceAction({ page: 1, limit: 15 }),
    listAdminCustomRequestsAction({ page: 1, limit: 15 }),
    listAdminEngagementReportsAction({ page: 1, limit: 15 }),
    getFounderDepartmentsWorkspaceAction(),
  ]);

  const founderIdentity = resolveFounderIdentity(session);

  return {
    user: {
      id: session.user.id,
      displayName:
        session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Administrator",
      email: session.profile?.email ?? session.user.email ?? null,
      platformRoles: session.platformRoles,
      founderIdentity: {
        isFounder: founderIdentity.isFounder,
        roleCode: founderIdentity.roleCode,
        functionalRole: founderIdentity.functionalRole,
        title: founderIdentity.title,
      },
    },
    availablePortals,
    initialDepartmentsWorkspace: departmentsRes.success ? departmentsRes.data : null,
    initialDepartmentsWorkspaceError: departmentsRes.success ? null : departmentsRes.error.message,
    initialSummary: summaryRes.success ? summaryRes.data : null,
    initialSummaryError: summaryRes.success ? null : summaryRes.error.message,
    initialShops: shopsRes.success ? shopsRes.data : [],
    initialShopsError: shopsRes.success ? null : shopsRes.error.message,
    initialProducts: productsRes.success ? productsRes.data : [],
    initialProductsError: productsRes.success ? null : productsRes.error.message,
    initialEnquiries: enquiriesRes.success ? enquiriesRes.data : [],
    initialEnquiriesError: enquiriesRes.success ? null : enquiriesRes.error.message,
    initialAuditLogs: logsRes.success ? logsRes.data : [],
    initialAuditLogsError: logsRes.success ? null : logsRes.error.message,
    initialUsers: usersRes.success ? usersRes.data : [],
    initialUsersError: usersRes.success ? null : usersRes.error.message,
    initialPricingDashboard: pricingRes.success ? pricingRes.data : null,
    initialPricingDashboardError: pricingRes.success ? null : pricingRes.error.message,
    initialTaxonomyWorkspace: taxRes.success ? taxRes.data : null,
    initialTaxonomyWorkspaceError: taxRes.success ? null : taxRes.error.message,
    initialEngagementWorkspace: engWorkRes.success ? engWorkRes.data : null,
    initialCustomRequests: customReqRes.success ? customReqRes.data : null,
    initialEngagementReports: reportsRes.success ? reportsRes.data : null,
  };
}
