import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "./customer-account-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Customer Account Portal.
 * Enforces zero-trust authentication: requires authenticated session
 * and active account profile.
 */
export default async function AccountPage() {
  await requireCustomerSession("/account");
  return <CustomerAccountView initialTab="bookings" />;
}
