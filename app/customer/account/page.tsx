import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "@/app/account/customer-account-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Customer Account Route.
 */
export default async function CustomerAccountRoute() {
  await requireCustomerSession("/customer/account");
  return <CustomerAccountView initialTab="bookings" />;
}
