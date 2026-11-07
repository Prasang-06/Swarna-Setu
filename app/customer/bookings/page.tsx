import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "@/app/account/customer-account-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Customer Bookings Route.
 */
export default async function CustomerBookingsRoute() {
  await requireCustomerSession("/customer/bookings");
  return <CustomerAccountView initialTab="bookings" />;
}
