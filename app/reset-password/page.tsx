import type { Metadata } from "next";
import type { PortalType } from "@/actions/auth";
import { ResetPasswordView } from "./reset-password-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reset Password | AURIVON",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage(props: {
  searchParams?: Promise<{ portal?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  const portal: PortalType =
    sp.portal === "seller" || sp.portal === "admin" ? sp.portal : "customer";
  return <ResetPasswordView initialPortal={portal} />;
}
