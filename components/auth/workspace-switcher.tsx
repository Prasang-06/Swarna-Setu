"use client";

import Link from "next/link";
import { ShieldCheck, Store, User } from "lucide-react";
import type { PortalType } from "@/actions/auth";

interface WorkspaceSwitcherProps {
  currentPortal: PortalType | "storefront";
  availablePortals: PortalType[];
  compact?: boolean;
}

const WORKSPACE_DESTINATIONS: Record<
  PortalType,
  { label: string; shortLabel: string; href: string; icon: typeof User }
> = {
  customer: {
    label: "Customer Portal",
    shortLabel: "Customer",
    href: "/customer/account",
    icon: User,
  },
  seller: {
    label: "Jeweller Portal",
    shortLabel: "Jeweller",
    href: "/seller/dashboard",
    icon: Store,
  },
  admin: {
    label: "Admin Console",
    shortLabel: "Admin",
    href: "/admin/dashboard",
    icon: ShieldCheck,
  },
};

/**
 * Displays direct workspace navigation strictly for portals authorized by the
 * verified server session (`availablePortals`). Never elevates or alters privileges.
 */
export function WorkspaceSwitcher({
  currentPortal,
  availablePortals,
  compact = false,
}: WorkspaceSwitcherProps) {
  const uniquePortals = Array.from(new Set(availablePortals));
  if (uniquePortals.length <= 1 && currentPortal !== "storefront") {
    return null;
  }
  if (uniquePortals.length === 0) {
    return null;
  }

  return (
    <div className={`workspace-switcher ${compact ? "is-compact" : ""}`} role="navigation" aria-label="Authorized portals">
      {uniquePortals.map((portal) => {
        const meta = WORKSPACE_DESTINATIONS[portal];
        const Icon = meta.icon;
        const isCurrent = portal === currentPortal;
        return (
          <Link
            key={portal}
            href={meta.href}
            aria-current={isCurrent ? "page" : undefined}
            className={`workspace-pill ${isCurrent ? "is-active" : ""}`}
            title={meta.label}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{compact ? meta.shortLabel : meta.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
