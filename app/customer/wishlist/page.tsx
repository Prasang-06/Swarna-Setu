import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "@/app/account/customer-account-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Customer Wishlist Route.
 */
export default async function CustomerWishlistRoute() {
  const session = await requireCustomerSession("/customer/wishlist");
  return (
    <CustomerAccountView
      initialTab="wishlist"
      user={{
        id: session.user.id,
        displayName: session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Customer",
        email: session.profile?.email ?? session.user.email ?? null,
        phone: session.profile?.phone ?? session.user.phone ?? null,
      }}
    />
  );
}
