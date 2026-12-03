import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Customer Account",
  description: "Private AURIVON customer account workspace.",
});

export default function AccountLayout({ children }: { children: ReactNode }) {
  return children;
}

