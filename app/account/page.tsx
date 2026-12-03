import { requireCustomerSession } from "@/lib/auth/guards";
import CustomerAccountView from "./customer-account-view";

export const dynamic = "force-dynamic";

interface AccountPageProps {
  searchParams?: Promise<{ tab?: string }>;
}

/**
 * Server-side protected entry point for Customer Account Portal.
 * Enforces zero-trust authentication: requires authenticated session
 * and active account profile.
 */
export default async function AccountPage({ searchParams }: AccountPageProps) {
  const session = await requireCustomerSession("/account");
  const params = searchParams ? await searchParams : {};
  const allowedTabs = [
    "overview",
    "profile",
    "orders",
    "bookings",
    "quotations",
    "wishlist",
    "addresses",
    "notifications",
    "preferences",
    "settings",
  ];
  const initialTab = params.tab && allowedTabs.includes(params.tab) ? params.tab : "overview";

  return (
    <CustomerAccountView
      initialTab={initialTab}
      user={{
        id: session.user.id,
        displayName: session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Customer",
        email: session.profile?.email ?? session.user.email ?? null,
        phone: session.profile?.phone ?? session.user.phone ?? null,
        avatarPath: session.profile?.avatarPath ?? null,
        accountStatus: session.profile?.accountStatus ?? "active",
      }}
    />
  );
}
