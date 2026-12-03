import type { Metadata } from "next";
import { CustomerRegisterView } from "@/components/auth/customer-register-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create Customer Account | AURIVON",
  description: "Register on AURIVON to browse verified jewellers, purchase ready-to-buy jewellery, and request showroom quotations.",
  robots: { index: false, follow: false },
};

export default async function RegisterPage(props: {
  searchParams?: Promise<{ returnUrl?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  return (
    <CustomerRegisterView
      initialReturnUrl={typeof sp.returnUrl === "string" ? sp.returnUrl : null}
    />
  );
}
