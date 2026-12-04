import type { Metadata } from "next";
import { CustomerLoginView } from "@/components/auth/customer-login-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Customer Sign In | AURIVON",
  description: "Sign in to your AURIVON customer account for orders, showroom quotations, and saved jewellery.",
  robots: { index: false, follow: false },
};

export default async function LoginPage(props: {
  searchParams?: Promise<{ returnUrl?: string; error?: string; reason?: string; reset?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  return (
    <CustomerLoginView
      initialReturnUrl={typeof sp.returnUrl === "string" ? sp.returnUrl : null}
      initialError={typeof sp.error === "string" ? sp.error : null}
      initialReason={typeof sp.reason === "string" ? sp.reason : null}
      initialReset={sp.reset === "success"}
    />
  );
}
