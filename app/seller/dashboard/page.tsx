import { requireSellerSession } from "@/lib/auth/guards";
import { loadSellerDashboardWorkspace } from "@/lib/seller/workspace";
import SellerDashboardView from "../seller-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Jeweller/Seller Dashboard.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active shop membership.
 */
export default async function SellerDashboardPage(props: {
  searchParams?: Promise<{ shopId?: string }>;
}) {
  const searchParams = props.searchParams ? await props.searchParams : {};
  const requestedShopId =
    typeof searchParams.shopId === "string" && searchParams.shopId.trim().length > 0
      ? searchParams.shopId.trim()
      : undefined;
  const returnUrl = requestedShopId
    ? `/seller/dashboard?shopId=${encodeURIComponent(requestedShopId)}`
    : "/seller/dashboard";
  const session = await requireSellerSession(returnUrl, requestedShopId);
  const workspaceProps = await loadSellerDashboardWorkspace(session, requestedShopId);
  return <SellerDashboardView {...workspaceProps} />;
}
