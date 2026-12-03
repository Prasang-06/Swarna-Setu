import type { Metadata } from "next";
import { CustomerRegisterView } from "@/components/auth/customer-register-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create Customer Account | AURIVON",
  robots: { index: false, follow: false },
};

export default async function CustomerRegisterPage(props: {
  searchParams?: Promise<{ returnUrl?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  return (
    <CustomerRegisterView
      initialReturnUrl={typeof sp.returnUrl === "string" ? sp.returnUrl : null}
    />
  );
}
