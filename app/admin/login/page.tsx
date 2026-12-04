import type { Metadata } from "next";
import { AdminLoginView } from "./admin-login-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Administrator Governance Login | AURIVON",
  description: "Restricted central governance authentication for authorized AURIVON platform administrators.",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage(props: {
  searchParams?: Promise<{ returnUrl?: string; error?: string; reason?: string; reset?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  return (
    <AdminLoginView
      initialReturnUrl={typeof sp.returnUrl === "string" ? sp.returnUrl : null}
      initialError={typeof sp.error === "string" ? sp.error : null}
      initialReason={typeof sp.reason === "string" ? sp.reason : null}
      initialReset={sp.reset === "success"}
    />
  );
}
