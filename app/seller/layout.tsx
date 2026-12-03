import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Jeweller Partner Portal",
  description: "Private AURIVON jeweller showroom workspace.",
});

export default function SellerLayout({ children }: { children: ReactNode }) {
  return children;
}

