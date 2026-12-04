"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Grid2x2, Heart, Home, Package, User } from "lucide-react";
import { getSessionSummaryAction, type SessionSummary } from "@/actions/auth";
import { useDemoStore } from "@/components/demo-store";
import { SESSION_UPDATED_EVENT } from "@/lib/catalogue/formatters";

const HIDDEN_PREFIXES = ["/admin", "/seller", "/checkout", "/auth"];

export function MobileBottomNav() {
  const pathname = usePathname() || "/";
  const { hydrated, favorites } = useDemoStore();
  const [session, setSession] = useState<SessionSummary | null>(null);

  useEffect(() => {
    let active = true;
    const sync = () => {
      getSessionSummaryAction()
        .then((res) => {
          if (!active) return;
          if (res.success) {
            setSession(res.data);
          } else {
            setSession(null);
          }
        })
        .catch(() => {
          if (active) setSession(null);
        });
    };

    sync();
    window.addEventListener(SESSION_UPDATED_EVENT, sync);
    return () => {
      active = false;
      window.removeEventListener(SESSION_UPDATED_EVENT, sync);
    };
  }, [pathname]);

  if (HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  const accountHref =
    session?.authenticated && session.portalRole === "admin"
      ? "/admin/dashboard"
      : session?.authenticated && session.portalRole === "seller"
        ? "/seller/dashboard"
        : session?.authenticated && session.portalRole === "customer"
          ? "/customer/account"
          : "/login";

  const items = [
    {
      label: "Home",
      href: "/",
      icon: Home,
      active: pathname === "/",
      badge: 0,
    },
    {
      label: "Categories",
      href: "/category/all",
      icon: Grid2x2,
      active:
        pathname.startsWith("/category") ||
        pathname.startsWith("/search") ||
        pathname.startsWith("/shops"),
      badge: 0,
    },
    {
      label: "Wishlist",
      href: "/customer/wishlist",
      icon: Heart,
      active: pathname.startsWith("/customer/wishlist"),
      badge: hydrated ? favorites.length : 0,
    },
    {
      label: "Orders",
      href: "/customer/orders",
      icon: Package,
      active: pathname.startsWith("/customer/orders") || pathname.startsWith("/orders"),
      badge: 0,
    },
    {
      label: "Account",
      href: accountHref,
      icon: User,
      active:
        pathname.startsWith("/customer/account") ||
        pathname.startsWith("/account") ||
        pathname === "/login" ||
        pathname === "/signup",
      badge: 0,
    },
  ];

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile primary navigation">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.label}
            href={item.href}
            className={`mobile-bottom-nav-item ${item.active ? "is-active" : ""}`}
            aria-current={item.active ? "page" : undefined}
          >
            <span className="mobile-bottom-nav-icon-wrap">
              <Icon size={20} strokeWidth={item.active ? 2.2 : 1.75} aria-hidden="true" />
              {item.badge > 0 && (
                <span className="mobile-bottom-nav-badge" aria-label={`${item.badge} saved items`}>
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </span>
            <span className="mobile-bottom-nav-label">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
