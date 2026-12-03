import type { Metadata } from "next";
import type { PortalType } from "@/actions/auth";
import { ForgotPasswordView } from "./forgot-password-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Password Recovery | AURIVON",
  robots: { index: false, follow: false },
};

export default async function ForgotPasswordPage(props: {
  searchParams?: Promise<{ portal?: string; error?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  const portal: PortalType =
    sp.portal === "seller" || sp.portal === "admin" ? sp.portal : "customer";
  return (
    <ForgotPasswordView
      initialPortal={portal}
      initialError={typeof sp.error === "string" ? sp.error : null}
    />
  );
}
