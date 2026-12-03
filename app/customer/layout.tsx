import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Customer Account Portal",
  description: "Private AURIVON customer enquiries, saved items, and profile workspace.",
});

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return children;
}

