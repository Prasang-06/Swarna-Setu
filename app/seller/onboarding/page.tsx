import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { getCurrentSession, hasActiveAccount } from "@/lib/auth/session";
import { requireSellerSession } from "@/lib/auth/guards";
import { getShopOnboardingWorkspaceAction } from "@/actions/onboarding";
import OnboardingWizardView from "./onboarding-wizard-view";

export const dynamic = "force-dynamic";

export default async function SellerOnboardingPage(props: {
  searchParams: Promise<{ shopId?: string; step?: string }>;
}) {
  const searchParams = await props.searchParams;
  const existingSession = await getCurrentSession();

  // Authenticated Google OAuth / registered users who have not yet initialized a showroom
  // should enter Step 1 showroom registration directly instead of bouncing back to /seller/login.
  if (
    existingSession &&
    hasActiveAccount(existingSession) &&
    !existingSession.shopMemberships.some((m) => m.status === "active")
  ) {
    redirect("/seller/register?oauth=seller");
  }

  const session = await requireSellerSession("/seller/onboarding");
  const activeMemberships = session.shopMemberships.filter((m) => m.status === "active");

  const requestedShopId = searchParams.shopId;
  const validRequested = requestedShopId
    ? activeMemberships.find((m) => m.shopId === requestedShopId)?.shopId
    : undefined;
  const targetShopId = validRequested ?? activeMemberships[0]?.shopId;

  const initialStep =
    searchParams.step && /^[1-4]$/.test(searchParams.step)
      ? Number(searchParams.step)
      : undefined;

  const workspaceRes = await getShopOnboardingWorkspaceAction(targetShopId);

  if (!workspaceRes.success) {
    return (
      <main style={{ minHeight: "80vh", background: "var(--paper)", padding: "48px 20px" }}>
        <div
          className="panel"
          style={{ maxWidth: 640, margin: "0 auto", padding: 28, textAlign: "center" }}
        >
          <ShieldAlert size={38} color="var(--gold-dark)" style={{ margin: "0 auto 12px" }} />
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>
            Onboarding &amp; KYC Vault Access Restricted
          </h1>
          <p style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.6, marginBottom: 20 }}>
            {workspaceRes.error.message}
          </p>
          <p style={{ color: "var(--muted)", fontSize: 12.5, lineHeight: 1.6, marginBottom: 22 }}>
            Under AURIVON tenant-isolation rules, compliance numbers (GSTIN, PAN, BIS licences) and
            uploaded KYC files are restricted strictly to showroom owners or explicitly authorized KYC
            managers.
          </p>
          <Link href="/seller/dashboard" className="button button--gold">
            <ArrowLeft size={14} /> Return to Jeweller Dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <OnboardingWizardView
      user={{
        id: session.user.id,
        displayName: session.profile?.displayName ?? session.user.email?.split("@")[0] ?? "Jeweller",
        email: session.profile?.email ?? session.user.email ?? null,
      }}
      memberships={activeMemberships.map((m) => ({
        shopId: m.shopId,
        role: m.role,
        shop: m.shop,
      }))}
      initialWorkspace={workspaceRes.data}
      initialRequestedStep={initialStep}
    />
  );
}

