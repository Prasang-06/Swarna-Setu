import type { Metadata } from "next";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { CompareView } from "./compare-view";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Compare Jewellery Pieces",
  description:
    "Compare jewellery weights, metal purity, hallmarks, and showroom availability side-by-side on AURIVON.",
  canonicalPath: "/compare",
  follow: true,
});

export default function ProductComparePage() {
  return <CompareView />;
}
