"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bell,
  ChevronRight,
  ClipboardList,
  Gem,
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  User,
} from "lucide-react";
import {
  getSessionSummaryAction,
  signOutAction,
  type PortalType,
} from "@/actions/auth";
import { getMyWishlistAction, getPublicProductsByIdsAction } from "@/actions/discovery";
import { listCustomerOrdersAction } from "@/actions/orders";
import { listCustomerQuotationsAction } from "@/actions/quotations";
import { listCustomerEnquiriesWorkspaceAction } from "@/actions/enquiries";
import { listCustomerAddressesAction } from "@/actions/fulfilment";
import { listMyNotificationsAction } from "@/actions/notifications";
import type { SerializedProduct } from "@/actions/catalogue";
import { ProductCard } from "@/components/product-card";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceSwitcher } from "@/components/auth/workspace-switcher";
import { SiteFooter } from "@/components/site-footer";
import { formatMoney, niceDate, useDemoStore } from "@/components/demo-store";
import { emitSessionUpdated } from "@/lib/catalogue/formatters";
import type { OrderDTO } from "@/lib/orders/types";
import type { QuotationDTO } from "@/lib/pricing/types";
import { CustomerProfilePanel } from "./components/customer-profile-panel";
import { CustomerOrdersPanel } from "./components/customer-orders-panel";
import { CustomerQuotationsPanel } from "./components/customer-quotations-panel";
import { CustomerAddressesPanel } from "./components/customer-addresses-panel";
import { CustomerNotificationsPanel } from "./components/customer-notifications-panel";
import { CustomerAccountSettingsPanel } from "./components/customer-account-settings-panel";

export type CustomerPortalTab =
  | "overview"
  | "profile"
  | "orders"
  | "bookings"
  | "wishlist"
  | "addresses"
  | "notifications"
  | "preferences";

const NAV_ITEMS: Array<{
  id: CustomerPortalTab;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: "overview",
    label: "Customer Dashboard",
    subtitle: "Account overview, quick actions, active orders, and issued quotations.",
    icon: LayoutDashboard,
  },
  {
    id: "orders",
    label: "My Orders",
    subtitle: "Track Direct Buy purchases, Shop & Collect passcodes, and insured home deliveries.",
    icon: Package,
  },
  {
    id: "bookings",
    label: "Quotations & Enquiries",
    subtitle: "Compare itemized showroom quotes, request revisions, and track custom requests.",
    icon: ClipboardList,
  },
  {
    id: "wishlist",
    label: "Wishlist",
    subtitle: "Saved ready-to-buy and bespoke jewellery inspirations.",
    icon: Heart,
  },
  {
    id: "addresses",
    label: "Saved Addresses",
    subtitle: "Manage verified delivery addresses and PIN codes for Direct Buy checkout.",
    icon: MapPin,
  },
  {
    id: "notifications",
    label: "Notifications",
    subtitle: "Updates on quotations, order milestones, and showroom handover readiness.",
    icon: Bell,
  },
  {
    id: "profile",
    label: "My Profile",
    subtitle: "Verified contact identity for showroom collection passcodes and receipts.",
    icon: User,
  },
  {
    id: "preferences",
    label: "Account Settings",
    subtitle: "Notification channels, account password security, and DPDP privacy rights.",
    icon: Settings,
  },
];

function normalizeTab(raw?: string): CustomerPortalTab {
  if (!raw) return "overview";
  if (raw === "quotations") return "bookings";
  if (raw === "settings") return "preferences";
  if (NAV_ITEMS.some((i) => i.id === raw)) return raw as CustomerPortalTab;
  return "overview";
}

interface CustomerAccountViewProps {
  initialTab?: string;
  user?: {
    id: string;
    displayName: string;
    email: string | null;
    phone: string | null;
    avatarPath?: string | null;
    accountStatus?: string;
  };
}

export default function CustomerAccountPage({
  initialTab = "overview",
  user,
}: CustomerAccountViewProps = {}) {
  const router = useRouter();
  const demoStore = useDemoStore();
  const favorites = demoStore.favorites || [];
  const showToast = demoStore.showToast || (() => {});
  const { cartCount, setCartDrawerOpen, isAuthenticatedUser } = demoStore;

  const [tab, setTab] = useState<CustomerPortalTab>(() => normalizeTab(initialTab));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [availablePortals, setAvailablePortals] = useState<PortalType[]>(["customer"]);

  const [currentUser, setCurrentUser] = useState(
    user
      ? {
          id: user.id,
          displayName: user.displayName,
          email: user.email || null,
          phone: user.phone || null,
          avatarPath: user.avatarPath || null,
          accountStatus: user.accountStatus || "active",
        }
      : {
          id: "",
          displayName: "Customer",
          email: null,
          phone: null,
          avatarPath: null,
          accountStatus: "active",
        }
  );

  // Dashboard Summary Data
  const [recentOrders, setRecentOrders] = useState<OrderDTO[]>([]);
  const [recentQuotes, setRecentQuotes] = useState<QuotationDTO[]>([]);
  const [enquiriesCount, setEnquiriesCount] = useState(0);
  const [addressesCount, setAddressesCount] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [summaryLoading, setSummaryLoading] = useState(true);

  // Wishlist State
  const [wishlistLoadedProducts, setWishlistLoadedProducts] = useState<SerializedProduct[]>([]);
  const [wishlistLoading, setWishlistLoading] = useState(false);

  useEffect(() => {
    setTab(normalizeTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    let active = true;
    getSessionSummaryAction()
      .then((res) => {
        if (active && res.success && res.data.authenticated) {
          const portals = res.data.availablePortals;
          setAvailablePortals(portals && portals.length > 0 ? portals : ["customer"]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const loadDashboardSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const [ordRes, qRes, enqRes, addrRes, notifRes] = await Promise.all([
        listCustomerOrdersAction(),
        listCustomerQuotationsAction(),
        listCustomerEnquiriesWorkspaceAction({ page: 1, limit: 1 }),
        listCustomerAddressesAction(),
        listMyNotificationsAction({ page: 1, limit: 1 }),
      ]);
      if (ordRes.success) setRecentOrders(ordRes.data);
      if (qRes.success) setRecentQuotes(qRes.data);
      if (enqRes.success) setEnquiriesCount(enqRes.data.totalCount);
      if (addrRes.success) setAddressesCount(addrRes.data.length);
      if (notifRes.success) setUnreadNotifications(notifRes.data.unreadCount);
    } catch {
      // Keep non-blocking partial stats
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboardSummary();
  }, [loadDashboardSummary]);

  const favKey = favorites.join(",");

  useEffect(() => {
    let active = true;
    async function loadWishlist() {
      setWishlistLoading(true);
      try {
        if (isAuthenticatedUser) {
          const res = await getMyWishlistAction({ page: 1, limit: 50 });
          if (active && res.success) {
            setWishlistLoadedProducts(res.data.items);
          }
        } else if (favorites.length > 0) {
          const res = await getPublicProductsByIdsAction(favorites);
          if (active && res.success) {
            setWishlistLoadedProducts(res.data.products);
          }
        } else if (active) {
          setWishlistLoadedProducts([]);
        }
      } catch {
        // Keep current list on transient error
      } finally {
        if (active) setWishlistLoading(false);
      }
    }
    void loadWishlist();
    return () => {
      active = false;
    };
  }, [favKey, favorites, isAuthenticatedUser]);

  const wishlistProducts = useMemo(
    () => wishlistLoadedProducts.filter((p) => favorites.includes(p.id)),
    [wishlistLoadedProducts, favorites]
  );

  const issuedQuotesCount = useMemo(
    () => recentQuotes.filter((q) => q.status === "issued" && !q.isExpired).length,
    [recentQuotes]
  );

  const activeOrdersCount = useMemo(
    () => recentOrders.filter((o) => o.status !== "completed" && o.status !== "cancelled").length,
    [recentOrders]
  );

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOutAction();
      emitSessionUpdated();
      showToast("Signed out of Customer Portal.", "info");
      router.push("/customer/login");
      router.refresh();
    } catch {
      window.location.href = "/customer/login";
    }
  }

  function handleProfileUpdated(updated: { displayName: string; phone: string | null }) {
    setCurrentUser((prev) => ({
      ...prev,
      displayName: updated.displayName,
      phone: updated.phone,
    }));
    emitSessionUpdated();
  }

  const activeNav = NAV_ITEMS.find((i) => i.id === tab) ?? NAV_ITEMS[0];

  function selectTab(next: CustomerPortalTab) {
    setTab(next);
    setSidebarOpen(false);
  }

  return (
    <div className="portal-shell--customer">
      {/* Dedicated Customer Portal Top Strip */}
      <header className="portal-identity-strip">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-button mobile-menu-button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label="Toggle customer portal menu"
          >
            <Menu size={17} />
          </button>
          <Link href="/" className="brand" aria-label="AURIVON home">
            <span className="brand-mark">
              <Gem size={18} strokeWidth={1.5} />
            </span>
            <span className="brand-copy">
              <strong>AURIVON</strong>
              <small>CUSTOMER ACCOUNT PORTAL</small>
            </span>
          </Link>
          <span className="portal-badge-chip">
            <User size={11} /> Customer Workspace
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <WorkspaceSwitcher
            currentPortal="customer"
            availablePortals={availablePortals}
            compact
          />
          <button
            type="button"
            className="button button--light button--sm"
            onClick={() => setCartDrawerOpen(true)}
            title="Open shopping bag"
          >
            <ShoppingBag size={14} /> Bag ({cartCount})
          </button>
          <Link href="/search" className="button button--quiet button--sm">
            Browse Catalogue <ArrowRight size={13} />
          </Link>
          <NotificationBell portalHref="/customer/account?tab=notifications" />
          <ThemeToggle compact />
        </div>
      </header>

      <main className="dashboard-shell" id="main-content">
        {sidebarOpen && (
          <div
            className="dashboard-backdrop"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Dedicated Customer Sidebar */}
        <aside className={`dashboard-sidebar ${sidebarOpen ? "is-open" : ""}`} aria-label="Customer portal navigation">
          <div style={{ padding: "0 8px 14px" }}>
            <div
              style={{
                background: "var(--paper-2)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius)",
                padding: "12px",
              }}
            >
              <div style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase", color: "var(--gold-dark)", letterSpacing: "0.06em" }}>
                Signed In Customer
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4, color: "var(--ink)" }}>
                {currentUser.displayName}
              </div>
              {currentUser.email && (
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2, wordBreak: "break-word" }}>
                  {currentUser.email}
                </div>
              )}
              <div style={{ marginTop: 8 }}>
                <span className="badge badge--success" style={{ fontSize: 10 }}>
                  <ShieldCheck size={10} /> Active Account
                </span>
              </div>
            </div>
          </div>

          <div className="sidebar-label">My Jewellery Journey</div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const badge =
              item.id === "orders"
                ? activeOrdersCount
                : item.id === "bookings"
                ? issuedQuotesCount || enquiriesCount
                : item.id === "wishlist"
                ? favorites.length
                : item.id === "addresses"
                ? addressesCount
                : item.id === "notifications"
                ? unreadNotifications
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-link ${tab === item.id ? "is-active" : ""}`}
                onClick={() => selectTab(item.id)}
              >
                <Icon size={16} />
                <span style={{ flex: 1, textAlign: "left" }}>{item.label}</span>
                {badge > 0 && <span className="nav-count">{badge}</span>}
              </button>
            );
          })}

          <div className="sidebar-label" style={{ marginTop: 20 }}>
            Storefront &amp; Actions
          </div>
          <Link className="sidebar-link" href="/search">
            <Store size={16} /> Explore Showrooms &amp; Pieces
          </Link>
          <Link className="sidebar-link" href="/custom-request">
            <Sparkles size={16} /> Custom Design Studio
          </Link>
          {availablePortals.includes("seller") && (
            <Link className="sidebar-link" href="/seller/dashboard">
              <Store size={16} /> Switch to Jeweller Portal
            </Link>
          )}
          {availablePortals.includes("admin") && (
            <Link className="sidebar-link" href="/admin/dashboard">
              <ShieldCheck size={16} /> Switch to Admin Console
            </Link>
          )}
          <button
            type="button"
            className="sidebar-link"
            disabled={signingOut}
            onClick={handleSignOut}
            style={{ color: "var(--red)" }}
          >
            <LogOut size={16} /> {signingOut ? "Signing out..." : "Sign Out"}
          </button>
        </aside>

        {/* Main Workspace Panel */}
        <section className="dashboard-main">
          <div className="dashboard-topbar">
            <div>
              <nav className="portal-breadcrumbs" aria-label="Breadcrumb">
                <Link href="/">AURIVON</Link>
                <ChevronRight size={12} aria-hidden="true" />
                <span>Customer Portal</span>
                <ChevronRight size={12} aria-hidden="true" />
                <strong>{activeNav.label}</strong>
              </nav>
              <h1 style={{ margin: 0 }}>{activeNav.label}</h1>
              <p>{activeNav.subtitle}</p>
            </div>
          </div>

          {tab === "overview" && (
            <div style={{ display: "grid", gap: 22 }}>
              <div className="metric-grid">
                <div className="metric-card">
                  <div className="metric-top">
                    <span>Total Orders</span>
                    <Package size={15} color="var(--gold-dark)" />
                  </div>
                  <div className="metric-value">{summaryLoading ? "—" : recentOrders.length}</div>
                  <div className="metric-foot">{activeOrdersCount} active in progress</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top">
                    <span>Showroom Quotations</span>
                    <ClipboardList size={15} color="var(--gold-dark)" />
                  </div>
                  <div className="metric-value">{summaryLoading ? "—" : recentQuotes.length}</div>
                  <div className="metric-foot">{issuedQuotesCount} awaiting your decision</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top">
                    <span>Saved Wishlist</span>
                    <Heart size={15} color="var(--gold-dark)" />
                  </div>
                  <div className="metric-value">{favorites.length}</div>
                  <div className="metric-foot">Ready for Direct Buy or quote</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top">
                    <span>Saved Addresses</span>
                    <MapPin size={15} color="var(--gold-dark)" />
                  </div>
                  <div className="metric-value">{summaryLoading ? "—" : addressesCount}</div>
                  <div className="metric-foot">{unreadNotifications} unread notifications</div>
                </div>
              </div>

              {/* Dual Purchasing Model Shortcuts */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
                <div className="panel" style={{ marginBottom: 0 }}>
                  <div className="panel-head">
                    <div>
                      <span className="badge badge--gold" style={{ marginBottom: 6 }}>Direct Buy</span>
                      <h2>Ready-to-Buy Artificial &amp; Fashion Jewellery</h2>
                      <p>Shop eligible curated pieces directly with showroom collection or verified home delivery.</p>
                    </div>
                  </div>
                  <div className="panel-body" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <Link href="/search" className="button button--gold button--sm">
                      Browse Eligible Pieces <ArrowRight size={13} />
                    </Link>
                    <button
                      type="button"
                      className="button button--light button--sm"
                      onClick={() => selectTab("orders")}
                    >
                      View My Orders
                    </button>
                  </div>
                </div>

                <div className="panel" style={{ marginBottom: 0 }}>
                  <div className="panel-head">
                    <div>
                      <span className="badge badge--info" style={{ marginBottom: 6 }}>Quotation &amp; Showroom</span>
                      <h2>Gold, Diamond &amp; Bespoke Commissions</h2>
                      <p>Request transparent itemized quotes from verified showrooms and inspect before handover.</p>
                    </div>
                  </div>
                  <div className="panel-body" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <Link href="/custom-request" className="button button--gold button--sm">
                      Open Custom Studio <Sparkles size={13} />
                    </Link>
                    <button
                      type="button"
                      className="button button--light button--sm"
                      onClick={() => selectTab("bookings")}
                    >
                      Review Quotations ({recentQuotes.length})
                    </button>
                  </div>
                </div>
              </div>

              {/* Recent Orders Preview */}
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Recent Orders &amp; Bookings</h2>
                    <p>Latest Direct Buy and quotation-backed orders on your account</p>
                  </div>
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    onClick={() => selectTab("orders")}
                  >
                    Open Full Order Tracker <ArrowRight size={13} />
                  </button>
                </div>
                <div className="panel-body">
                  {recentOrders.length === 0 ? (
                    <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
                      No orders placed yet. Explore ready-to-buy jewellery or accept a showroom quotation to start an order.
                    </p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {recentOrders.slice(0, 4).map((ord) => (
                        <div
                          key={ord.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 12,
                            flexWrap: "wrap",
                            padding: "10px 14px",
                            border: "1px solid var(--line)",
                            borderRadius: "var(--radius)",
                            background: "var(--paper-2)",
                          }}
                        >
                          <div>
                            <strong>{ord.orderNumber}</strong> · {ord.shopName}
                            <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>
                              {niceDate(ord.createdAt)} · {ord.fulfilmentType === "home_delivery" ? "Home Delivery" : "Shop & Collect"}
                            </div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <span className="badge badge--gold">{ord.status.replace(/_/g, " ")}</span>
                            <strong>{formatMoney(Number(ord.totalAmount))}</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "profile" && (
            <CustomerProfilePanel
              user={currentUser}
              onSignOut={() => void handleSignOut()}
              onTabChange={(next) => selectTab(normalizeTab(String(next)))}
              onProfileUpdated={handleProfileUpdated}
            />
          )}

          {tab === "orders" && <CustomerOrdersPanel />}

          {tab === "bookings" && <CustomerQuotationsPanel onToast={showToast} />}

          {tab === "wishlist" && (
            <div>
              <div className="section-header">
                <div className="section-header-copy">
                  <span className="kicker">Saved Designs &amp; Favourites</span>
                  <h2>My Wishlist &amp; Custom Inspirations</h2>
                  <p>Saved jewellery pieces ready for Direct Buy, side-by-side comparison, or showroom quotation.</p>
                </div>
                <span className="badge">{wishlistProducts.length} pieces saved</span>
              </div>

              {wishlistLoading && wishlistProducts.length === 0 ? (
                <div className="panel" style={{ textAlign: "center", padding: "60px 20px" }}>
                  <p style={{ color: "var(--muted)", fontSize: 13 }}>Loading your saved jewellery pieces...</p>
                </div>
              ) : wishlistProducts.length === 0 ? (
                <div className="panel" style={{ textAlign: "center", padding: "60px 20px" }}>
                  <Heart size={36} color="var(--gold-dark)" style={{ margin: "0 auto 12px" }} />
                  <h3>Your Wishlist is Empty</h3>
                  <p style={{ color: "var(--muted)", maxWidth: 460, margin: "0 auto 20px", fontSize: 13 }}>
                    Save any jewellery piece while browsing to compare weights, purity, or request a showroom quotation.
                  </p>
                  <Link href="/search" className="button button--gold">
                    Explore Collection <ArrowRight size={14} />
                  </Link>
                </div>
              ) : (
                <div className="products-grid">
                  {wishlistProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "addresses" && <CustomerAddressesPanel onToast={showToast} />}

          {tab === "notifications" && <CustomerNotificationsPanel />}

          {tab === "preferences" && <CustomerAccountSettingsPanel onToast={showToast} />}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
