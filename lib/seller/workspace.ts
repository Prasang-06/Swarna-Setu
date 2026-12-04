import "server-only";
import type { PortalType } from "@/actions/auth";
import { validateAdminAccess, validateCustomerAccess, validateSellerAccess } from "@/lib/auth/guards";
import type { AppSession } from "@/lib/auth/session";
import { getSellerShopWorkspaceAction } from "@/actions/shops";
import { getShopBranchesWorkspaceAction } from "@/actions/branches";
import { getShopTeamWorkspaceAction } from "@/actions/team";
import { listPublicCategoriesAction, listShopProductsAction } from "@/actions/catalogue";
import { listShopEnquiriesWorkspaceAction } from "@/actions/enquiries";
import { listMyNotificationsAction } from "@/actions/notifications";
import { getPublicCurrentGoldRatesAction } from "@/actions/pricing";
import { listShopQuotationsAction } from "@/actions/quotations";
import { getTaxonomyTreeAction } from "@/actions/taxonomy";

/**
 * Shared server-side workspace loader for both `/seller` and `/seller/dashboard`
 * so both routes receive identical, authorization-checked showroom props.
 */
export async function loadSellerDashboardWorkspace(
  session: AppSession,
  requestedShopId?: string
) {
  const activeMemberships = session.shopMemberships.filter((m) => m.status === "active");
  const matchedMembership = requestedShopId
    ? activeMemberships.find((m) => m.shopId === requestedShopId)
    : undefined;
  const defaultShopId = matchedMembership?.shopId ?? activeMemberships[0]?.shopId;

  const availablePortals: PortalType[] = [];
  if (validateCustomerAccess(session).allowed) availablePortals.push("customer");
  if (validateSellerAccess(session).allowed) availablePortals.push("seller");
  if (validateAdminAccess(session).allowed) availablePortals.push("admin");

  const [
    shopRes,
    branchesRes,
    teamRes,
    catRes,
    treeRes,
    prodRes,
    enquiriesRes,
    quotesRes,
    ratesRes,
    notifRes,
  ] = defaultShopId
    ? await Promise.all([
        getSellerShopWorkspaceAction(defaultShopId),
        getShopBranchesWorkspaceAction(defaultShopId),
        getShopTeamWorkspaceAction(defaultShopId),
        listPublicCategoriesAction(),
        getTaxonomyTreeAction(),
        listShopProductsAction(defaultShopId, { page: 1, limit: 100 }),
        listShopEnquiriesWorkspaceAction(defaultShopId, { bucket: "all", page: 1, limit: 15 }),
        listShopQuotationsAction(defaultShopId),
        getPublicCurrentGoldRatesAction(),
        listMyNotificationsAction({ limit: 15 }),
      ])
    : [
        null,
        null,
        null,
        await listPublicCategoriesAction(),
        await getTaxonomyTreeAction(),
        null,
        null,
        null,
        await getPublicCurrentGoldRatesAction(),
        await listMyNotificationsAction({ limit: 15 }),
      ];

  return {
    user: {
      id: session.user.id,
      displayName: session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Jeweller",
      email: session.profile?.email ?? session.user.email ?? null,
      phone: session.profile?.phone ?? session.user.phone ?? null,
      accountStatus: session.profile?.accountStatus ?? "active",
    },
    availablePortals,
    memberships: activeMemberships.map((m) => ({
      shopId: m.shopId,
      role: m.role,
      shop: m.shop,
    })),
    initialShop: shopRes && shopRes.success ? shopRes.data : null,
    initialShopError: shopRes && !shopRes.success ? shopRes.error.message : null,
    initialBranchesWorkspace: branchesRes && branchesRes.success ? branchesRes.data : null,
    initialBranchesError: branchesRes && !branchesRes.success ? branchesRes.error.message : null,
    initialTeamWorkspace: teamRes && teamRes.success ? teamRes.data : null,
    initialTeamError: teamRes && !teamRes.success ? teamRes.error.message : null,
    categories: catRes.success ? catRes.data : [],
    initialTaxonomyTree: treeRes.success ? treeRes.data : null,
    initialProducts: prodRes && prodRes.success ? prodRes.data.products : [],
    initialProductsTotal: prodRes && prodRes.success ? prodRes.data.total : 0,
    initialProductsTotalPages: prodRes && prodRes.success ? prodRes.data.totalPages : 1,
    initialCatalogueCapabilities:
      prodRes && prodRes.success ? prodRes.data.capabilities ?? null : null,
    initialProductsError: prodRes && !prodRes.success ? prodRes.error.message : null,
    initialEnquiries: enquiriesRes && enquiriesRes.success ? enquiriesRes.data.items : [],
    initialEnquiriesWorkspace: enquiriesRes && enquiriesRes.success ? enquiriesRes.data : null,
    initialEnquiriesError:
      enquiriesRes && !enquiriesRes.success ? enquiriesRes.error.message : null,
    initialQuotations: quotesRes && quotesRes.success ? quotesRes.data : [],
    initialGoldRates: ratesRes.success ? ratesRes.data : null,
    initialNotifications: notifRes && notifRes.success ? notifRes.data : null,
  };
}
