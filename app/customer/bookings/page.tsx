import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "@/app/account/customer-account-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Customer Enquiries Route.
 */
export default async function CustomerBookingsRoute() {
  const session = await requireCustomerSession("/customer/bookings");
  return (
    <CustomerAccountView
      initialTab="bookings"
      user={{
        id: session.user.id,
        displayName: session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Customer",
        email: session.profile?.email ?? session.user.email ?? null,
        phone: session.profile?.phone ?? session.user.phone ?? null,
      }}
    />
  );
}
