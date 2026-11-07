import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "@/app/account/customer-account-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Customer Wishlist Route.
 */
export default async function CustomerWishlistRoute() {
  await requireCustomerSession("/customer/wishlist");
  return <CustomerAccountView initialTab="wishlist" />;
}
