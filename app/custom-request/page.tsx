import type { Metadata } from "next";
import { requireCustomerSession } from "@/lib/auth/guards";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { getCustomRequestStudioOptionsAction } from "@/actions/custom-requests";
import { CustomRequestStudio } from "./custom-request-studio";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Custom Jewellery Studio",
  description:
    "Submit bespoke jewellery briefs and private design references directly to verified Nagpur jewellers on AURIVON.",
  canonicalPath: "/custom-request",
});

export default async function CustomRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ shopId?: string }>;
}) {
  const sp = await searchParams;
  const initialShopId = typeof sp?.shopId === "string" ? sp.shopId : "";
  const returnPath = initialShopId
    ? `/custom-request?shopId=${encodeURIComponent(initialShopId)}`
    : "/custom-request";

  const session = await requireCustomerSession(returnPath);
  const optionsRes = await getCustomRequestStudioOptionsAction();

  const options = optionsRes.success
    ? optionsRes.data
    : {
        taxonomyTree: { nodes: [], roots: [] },
        verifiedShowrooms: [],
        metalSuggestions: [
          "Gold (Yellow)",
          "Gold (Rose)",
          "Gold (White)",
          "Platinum",
          "Silver",
          "Mixed / Need Guidance",
        ],
        puritySuggestions: [
          "22K BIS Hallmark (916)",
          "18K Gold (750)",
          "24K Fine Gold (999)",
          "14K Gold (585)",
          "925 Sterling Silver",
          "950 Platinum",
          "Not sure — advise me",
        ],
        occasionSuggestions: [
          "Bridal / Wedding",
          "Engagement / Ring Ceremony",
          "Festive / Heirloom",
          "Daily Elegance",
          "Anniversary / Gift",
        ],
      };

  return (
    <CustomRequestStudio
      options={options}
      initialShopId={initialShopId}
      customer={{
        displayName:
          session.profile?.displayName ??
          session.user.email?.split("@")[0] ??
          "Customer",
        email: session.profile?.email ?? session.user.email ?? "",
        phone: session.profile?.phone ?? session.user.phone ?? "",
      }}
    />
  );
}

