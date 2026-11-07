import { requireSellerSession } from "@/lib/auth/guards";
import SellerDashboardView from "./seller-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Jeweller/Seller Portal.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active shop membership.
 */
export default async function SellerPage() {
  await requireSellerSession("/seller");
  return <SellerDashboardView />;
}
