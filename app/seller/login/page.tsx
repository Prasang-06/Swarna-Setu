import type { Metadata } from "next";
import { SellerLoginView } from "./seller-login-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Jeweller Showroom Login | AURIVON",
  description: "Sign in to AURIVON Merchant Desk to manage your jewellery showroom inventory, orders, and quotations.",
  robots: { index: false, follow: false },
};

export default async function SellerLoginPage(props: {
  searchParams?: Promise<{ returnUrl?: string; error?: string; reset?: string }>;
}) {
  const sp = props.searchParams ? await props.searchParams : {};
  return (
    <SellerLoginView
      initialReturnUrl={typeof sp.returnUrl === "string" ? sp.returnUrl : null}
      initialError={typeof sp.error === "string" ? sp.error : null}
      initialReset={sp.reset === "success"}
    />
  );
}
