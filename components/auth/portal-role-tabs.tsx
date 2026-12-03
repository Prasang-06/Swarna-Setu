"use client";

import Link from "next/link";
import { ShieldCheck, Store, User } from "lucide-react";
import type { PortalType } from "@/actions/auth";

interface PortalRoleTabsProps {
  activePortal: PortalType;
  theme?: "light" | "dark" | "slate";
}

const PUBLIC_PORTALS: Array<{
  id: PortalType;
  label: string;
  caption: string;
  href: string;
  icon: typeof User;
}> = [
  {
    id: "customer",
    label: "Customer",
    caption: "Orders & Quotes",
    href: "/login",
    icon: User,
  },
  {
    id: "seller",
    label: "Jeweller",
    caption: "Showroom Desk",
    href: "/seller/login",
    icon: Store,
  },
];

export function PortalRoleTabs({ activePortal, theme = "light" }: PortalRoleTabsProps) {
  if (activePortal === "admin") {
    return (
      <div
        className={`portal-role-tabs portal-role-tabs--${theme}`}
        style={{ gridTemplateColumns: "1fr" }}
        aria-label="Administrator authentication boundary"
      >
        <div className="portal-role-tab is-active" aria-current="page">
          <span className="portal-role-tab-title">
            <ShieldCheck size={13} aria-hidden="true" />
            Platform Administrator
          </span>
          <small>Restricted Central Governance Console</small>
        </div>
      </div>
    );
  }

  return (
    <nav
      aria-label="Switch between Customer and Jeweller login"
      className={`portal-role-tabs portal-role-tabs--${theme}`}
    >
      {PUBLIC_PORTALS.map((portal) => {
        const Icon = portal.icon;
        const isActive = portal.id === activePortal;
        return (
          <Link
            key={portal.id}
            href={portal.href}
            aria-current={isActive ? "page" : undefined}
            className={`portal-role-tab ${isActive ? "is-active" : ""}`}
          >
            <span className="portal-role-tab-title">
              <Icon size={13} aria-hidden="true" />
              {portal.label}
            </span>
            <small>{portal.caption}</small>
          </Link>
        );
      })}
    </nav>
  );
}
