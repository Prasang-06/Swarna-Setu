import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Platform Governance Administration",
  description: "Private AURIVON administrative workspace.",
});

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}

