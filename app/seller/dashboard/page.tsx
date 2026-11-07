import { requireSellerSession } from "@/lib/auth/guards";
import SellerDashboardView from "../seller-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Jeweller/Seller Dashboard.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active shop membership.
 */
export default async function SellerDashboardPage() {
  await requireSellerSession("/seller/dashboard");
  return <SellerDashboardView />;
}
