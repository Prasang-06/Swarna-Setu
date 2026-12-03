"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Gem,
  Heart,
  LogOut,
  MapPin,
  Menu,
  MessageSquareText,
  Scale,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  User,
  UserCheck,
  X,
} from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceSwitcher } from "@/components/auth/workspace-switcher";
import { useDemoStore } from "./demo-store";
import { CartDrawer } from "./cart-drawer";
import { SavedDrawer } from "./saved-drawer";
import { getSessionSummaryAction, signOutAction, type SessionSummary } from "@/actions/auth";
import { getSearchSuggestionsAction } from "@/actions/discovery";
import { getTaxonomyTreeAction } from "@/actions/taxonomy";
import {
  SESSION_UPDATED_EVENT,
  emitSessionUpdated,
  formatWeightGrams,
  getProductAttribute,
  getProductPathId,
  getProductPrimaryImage,
  getShopMonogram,
} from "@/lib/catalogue/formatters";
import type { DiscoverySearchSuggestionResult } from "@/lib/discovery/types";
import type { TaxonomyTreeRootNode } from "@/lib/taxonomy/types";

const BASE_NAV_ITEMS: Array<{ name: string; href: string; isCustom?: boolean }> = [
  { name: "All Jewellery", href: "/category/all" },
  { name: "Gold (22K)", href: "/category/gold" },
  { name: "Diamonds", href: "/category/diamonds" },
];

const TRAILING_NAV_ITEMS: Array<{ name: string; href: string; isCustom?: boolean }> = [
  { name: "Bridal Sets", href: "/category/bridal" },
  { name: "Custom Studio", href: "/custom-request", isCustom: true },
];

const EMPTY_SUGGESTIONS: DiscoverySearchSuggestionResult = {
  products: [],
  shops: [],
  categories: [],
  totalMatchingProducts: 0,
};

export function SiteHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const { favorites, compareIds, cartCount, setSavedDrawerOpen, setCartDrawerOpen, showToast } = useDemoStore();

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [taxonomyRoots, setTaxonomyRoots] = useState<TaxonomyTreeRootNode[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signInMenuOpen, setSignInMenuOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<DiscoverySearchSuggestionResult>(EMPTY_SUGGESTIONS);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);

  const searchRef = useRef<HTMLFormElement>(null);
  const signInMenuRef = useRef<HTMLDivElement>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    async function refreshSession() {
      try {
        const res = await getSessionSummaryAction();
        if (active && res.success) {
          setSession(res.data);
        }
      } catch {
        // Ignore transient session errors
      }
    }
    void refreshSession();

    const onSessionEvent = () => {
      void refreshSession();
    };
    window.addEventListener(SESSION_UPDATED_EVENT, onSessionEvent);
    return () => {
      active = false;
      window.removeEventListener(SESSION_UPDATED_EVENT, onSessionEvent);
    };
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith("/seller") || pathname.startsWith("/admin")) return;
    let active = true;
    getTaxonomyTreeAction()
      .then((res) => {
        if (active && res.success) {
          setTaxonomyRoots(res.data.roots.filter((r) => r.isActive));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  // Debounced server-backed instant search suggestions
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSuggestions(EMPTY_SUGGESTIONS);
      setSuggestionsLoading(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSuggestionsLoading(true);

    const timer = window.setTimeout(() => {
      getSearchSuggestionsAction(trimmed)
        .then((res) => {
          if (seq !== searchSeqRef.current) return;
          if (res.success) {
            setSuggestions(res.data);
          } else {
            setSuggestions(EMPTY_SUGGESTIONS);
          }
        })
        .catch(() => {
          if (seq === searchSeqRef.current) {
            setSuggestions(EMPTY_SUGGESTIONS);
          }
        })
        .finally(() => {
          if (seq === searchSeqRef.current) {
            setSuggestionsLoading(false);
          }
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (signInMenuRef.current && !signInMenuRef.current.contains(e.target as Node)) {
        setSignInMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const navCategories = useMemo(() => {
    const dbItems =
      taxonomyRoots.length > 0
        ? taxonomyRoots.slice(0, 7).map((root) => ({
            name: root.name,
            href: `/category/${root.slug}`,
            isCustom: false,
          }))
        : [
            { name: "Necklaces", href: "/category/necklaces", isCustom: false },
            { name: "Earrings", href: "/category/earrings", isCustom: false },
            { name: "Rings", href: "/category/rings", isCustom: false },
            { name: "Bangles", href: "/category/bangles", isCustom: false },
            { name: "Chains", href: "/category/chains", isCustom: false },
            { name: "Pendants", href: "/category/pendants", isCustom: false },
          ];
    return [...BASE_NAV_ITEMS, ...dbItems, ...TRAILING_NAV_ITEMS];
  }, [taxonomyRoots]);

  // Do not render storefront header on Seller or Admin workspaces
  if (pathname.startsWith("/seller") || pathname.startsWith("/admin")) {
    return null;
  }

  // Dedicated Customer Account Portal renders its own workspace header + sidebar,
  // while still mounting the shared Cart & Saved drawers cleanly.
  const isCustomerPortalWorkspace =
    pathname === "/account" ||
    pathname.startsWith("/account/") ||
    pathname === "/customer/account" ||
    pathname.startsWith("/customer/account/") ||
    pathname === "/customer/orders" ||
    pathname.startsWith("/customer/orders/") ||
    pathname === "/customer/bookings" ||
    pathname.startsWith("/customer/bookings/") ||
    pathname === "/customer/wishlist" ||
    pathname.startsWith("/customer/wishlist/");

  if (isCustomerPortalWorkspace) {
    return (
      <>
        <SavedDrawer />
        <CartDrawer />
      </>
    );
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    setSearchFocused(false);
    setMenuOpen(false);
    if (!q) {
      router.push("/search");
      return;
    }
    router.push(`/search?q=${encodeURIComponent(q)}`);
  }

  async function handleSignOut() {
    const res = await signOutAction();
    setMenuOpen(false);
    if (res.success) {
      setSession({
        authenticated: false,
        portalRole: "guest",
        shopMemberships: [],
        platformRoles: [],
      });
      emitSessionUpdated();
      showToast("Signed out cleanly.", "info");
      router.refresh();
    }
  }

  const cleanQ = searchQuery.trim();
  const hasAnySuggestion =
    suggestions.products.length > 0 ||
    suggestions.shops.length > 0 ||
    suggestions.categories.length > 0;

  const accountHref =
    session?.portalRole === "admin"
      ? "/admin/dashboard"
      : session?.portalRole === "seller"
      ? "/seller/dashboard"
      : "/customer/account";

  const firstName = session?.authenticated
    ? (session.displayName || session.email?.split("@")[0] || "Account").split(" ")[0]
    : null;

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <div className="announcement-strip">
        <div className="container-wide announcement-inner">
          <div className="announcement-badges">
            <span className="announcement-badge">
              <ShieldCheck size={12} /> Verified Nagpur Jewellery Showrooms
            </span>
            <span className="announcement-divider">·</span>
            <span>Direct Buy &amp; Showroom Quotations</span>
            <span className="announcement-divider">·</span>
            <span>Verified Inspection &amp; Secure Delivery</span>
          </div>
          <div className="announcement-location">
            <MapPin size={11} /> Nagpur Pilot Marketplace
          </div>
        </div>
      </div>

      <header className="site-header">
        <div className="site-header-main container-wide">
          <Link
            className="brand"
            href="/"
            aria-label="AURIVON home"
            onClick={() => setMenuOpen(false)}
          >
            <span className="brand-mark">
              <Gem size={20} strokeWidth={1.5} />
            </span>
            <span className="brand-copy">
              <strong>AURIVON</strong>
              <small>JEWELLERY, MADE CLOSER</small>
            </span>
          </Link>

          <form
            onSubmit={handleSearchSubmit}
            className="header-search-wrapper"
            ref={searchRef}
          >
            <div className={`search-field ${searchFocused ? "is-focused" : ""}`}>
              <button
                type="submit"
                className="search-icon-btn"
                aria-label="Search"
                title="Search jewellery and showrooms"
              >
                <Search size={15} className="search-icon" />
              </button>
              <input
                id="site-search-input"
                type="search"
                autoComplete="off"
                placeholder="Search jewellery, 22K gold, SKU, diamond, or Nagpur showrooms..."
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search jewellery and showrooms"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => {
                    setSearchQuery("");
                    setSuggestions(EMPTY_SUGGESTIONS);
                  }}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {searchFocused && cleanQ && (
              <div className="search-dropdown-menu" role="listbox">
                {suggestionsLoading && !hasAnySuggestion ? (
                  <div className="search-dropdown-empty">
                    <span>Searching verified Nagpur catalogue...</span>
                  </div>
                ) : hasAnySuggestion ? (
                  <>
                    {suggestions.categories.length > 0 && (
                      <div className="search-dropdown-section">
                        <div className="search-dropdown-header">Matching Categories</div>
                        <div className="search-cat-chips">
                          {suggestions.categories.map((cat) => (
                            <Link
                              key={cat.id}
                              href={`/category/${cat.slug}`}
                              className="facet-pill-btn"
                              onClick={() => {
                                setSearchFocused(false);
                                setSearchQuery("");
                              }}
                            >
                              <Tag size={10} style={{ marginRight: 4, verticalAlign: "middle" }} />
                              {cat.name}
                              {typeof cat.productCount === "number"
                                ? ` (${cat.productCount})`
                                : ""}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    {suggestions.products.length > 0 && (
                      <div className="search-dropdown-section">
                        <div className="search-dropdown-header">Jewellery Matches</div>
                        {suggestions.products.map((prod) => {
                          const purity = getProductAttribute(prod, "purity");
                          return (
                            <Link
                              key={prod.id}
                              href={`/product/${getProductPathId(prod)}`}
                              className="search-dropdown-item"
                              onClick={() => {
                                setSearchFocused(false);
                                setSearchQuery("");
                              }}
                            >
                              <img
                                src={getProductPrimaryImage(prod)}
                                alt={prod.title}
                                className="search-item-img"
                              />
                              <div className="search-item-details">
                                <span className="search-item-name">{prod.title}</span>
                                <span className="search-item-meta">
                                  {purity ? `${purity} · ` : ""}
                                  {formatWeightGrams(prod.grossWeight, prod.netWeight)} ·{" "}
                                  {prod.shop?.displayName || "Verified Showroom"}
                                </span>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    )}

                    {suggestions.shops.length > 0 && (
                      <div className="search-dropdown-section">
                        <div className="search-dropdown-header">Verified Showrooms</div>
                        {suggestions.shops.map((s) => (
                          <Link
                            key={s.id}
                            href={`/shops/${s.slug}`}
                            className="search-dropdown-item search-dropdown-shop"
                            onClick={() => {
                              setSearchFocused(false);
                              setSearchQuery("");
                            }}
                          >
                            <span className="search-shop-avatar">
                              {getShopMonogram(s.displayName)}
                            </span>
                            <div className="search-item-details">
                              <span className="search-item-name">{s.displayName}</span>
                              <span className="search-item-meta">
                                {s.locality || "Nagpur"} · {s.productCount ?? 0} active listings
                              </span>
                            </div>
                          </Link>
                        ))}
                      </div>
                    )}

                    <div className="search-dropdown-footer">
                      <Link
                        href={`/search?q=${encodeURIComponent(cleanQ)}`}
                        onClick={() => setSearchFocused(false)}
                        className="search-view-all"
                      >
                        View all matching pieces ({suggestions.totalMatchingProducts})
                        <ArrowRight size={12} />
                      </Link>
                    </div>
                  </>
                ) : (
                  <div className="search-dropdown-empty">
                    <span>No pieces found matching &ldquo;{cleanQ}&rdquo;</span>
                    <small>
                      Try searching for &ldquo;Saaj&rdquo;, &ldquo;Mangalsutra&rdquo;,
                      &ldquo;Diamond&rdquo; or a Nagpur showroom
                    </small>
                  </div>
                )}
              </div>
            )}
          </form>

          <div className="header-actions">
            <button
              type="button"
              className="header-action-btn"
              onClick={() => setCartDrawerOpen(true)}
              aria-label={`Open shopping bag (${cartCount})`}
              title="Shopping bag"
            >
              <ShoppingBag size={18} />
              {cartCount > 0 && (
                <span className="action-badge">{cartCount}</span>
              )}
              <span className="action-label">Bag</span>
            </button>

            <button
              type="button"
              className="header-action-btn wishlist-btn"
              onClick={() => setSavedDrawerOpen(true)}
              aria-label={`View saved items (${favorites.length})`}
              title="Saved wishlist"
            >
              <Heart size={18} className={favorites.length > 0 ? "has-saved" : ""} />
              {favorites.length > 0 && (
                <span className="action-badge">{favorites.length}</span>
              )}
              <span className="action-label">Saved</span>
            </button>

            <Link
              href="/compare"
              className="header-action-btn"
              title="Compare jewellery specifications"
              aria-label={`Compare items (${compareIds.length})`}
            >
              <Scale size={18} />
              {compareIds.length > 0 && (
                <span className="action-badge">{compareIds.length}</span>
              )}
              <span className="action-label">Compare</span>
            </Link>

            <Link
              href="/customer/bookings"
              className="header-action-btn"
              title="Track your showroom enquiries"
            >
              <MessageSquareText size={18} />
              <span className="action-label">Enquiries</span>
            </Link>

            {session?.authenticated && (
              <NotificationBell portalHref={accountHref} />
            )}

            {session?.authenticated ? (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Link
                  href={accountHref}
                  className="header-action-btn"
                  title={`Signed in as ${session.displayName || session.email}`}
                  aria-label="My Account"
                >
                  <UserCheck size={18} color="var(--gold-dark)" />
                  <span className="action-label">{firstName}</span>
                </Link>
                {session.availablePortals && session.availablePortals.length > 1 && (
                  <WorkspaceSwitcher
                    currentPortal="storefront"
                    availablePortals={session.availablePortals}
                    compact
                  />
                )}
              </div>
            ) : (
              <div className="header-signin-wrap" ref={signInMenuRef}>
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  style={{ gap: 6 }}
                  aria-expanded={signInMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setSignInMenuOpen((prev) => !prev)}
                  title="Choose role and sign in"
                >
                  <User size={13} /> Sign In
                </button>
                {signInMenuOpen && (
                  <div className="header-signin-menu" role="menu" aria-label="Sign in portal selection">
                    <Link
                      href="/login"
                      role="menuitem"
                      className="header-signin-option"
                      onClick={() => setSignInMenuOpen(false)}
                    >
                      <User size={16} color="var(--gold-dark)" />
                      <div>
                        <strong>Customer Sign In</strong>
                        <small>Orders, wishlist &amp; quotations</small>
                      </div>
                    </Link>
                    <Link
                      href="/register"
                      role="menuitem"
                      className="header-signin-option"
                      onClick={() => setSignInMenuOpen(false)}
                    >
                      <UserCheck size={16} color="var(--gold-dark)" />
                      <div>
                        <strong>Create Customer Account</strong>
                        <small>Shop direct &amp; track enquiries</small>
                      </div>
                    </Link>
                    <Link
                      href="/seller/login"
                      role="menuitem"
                      className="header-signin-option"
                      onClick={() => setSignInMenuOpen(false)}
                    >
                      <Store size={16} color="var(--gold-dark)" />
                      <div>
                        <strong>Jeweller Showroom</strong>
                        <small>Inventory, orders &amp; quotations desk</small>
                      </div>
                    </Link>
                  </div>
                )}
              </div>
            )}

            <ThemeToggle />

            <button
              type="button"
              className="icon-button mobile-menu-button"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        <nav className="header-categories-nav" aria-label="Jewellery categories">
          <div className="container-wide categories-inner">
            {navCategories.map((cat) => (
              <Link
                key={`${cat.name}-${cat.href}`}
                href={cat.href}
                className={`category-nav-link ${cat.isCustom ? "is-accent" : ""}`}
                onClick={() => setMenuOpen(false)}
              >
                {cat.isCustom && <Sparkles size={12} className="accent-icon" />}
                {cat.name}
              </Link>
            ))}
          </div>
        </nav>

        {menuOpen && (
          <div className="mobile-menu-drawer">
            <form onSubmit={handleSearchSubmit} className="mobile-menu-search">
              <div className="search-field">
                <button
                  type="submit"
                  className="search-icon-btn"
                  aria-label="Search"
                  title="Search jewellery and showrooms"
                >
                  <Search size={15} />
                </button>
                <input
                  placeholder="Search jewellery & showrooms..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search jewellery and showrooms"
                />
              </div>
            </form>

            <div className="mobile-category-list">
              <div className="mobile-section-title">Shop by Category</div>
              {navCategories.map((cat) => (
                <Link
                  key={`m-${cat.name}-${cat.href}`}
                  href={cat.href}
                  className="mobile-nav-item"
                  onClick={() => setMenuOpen(false)}
                >
                  <span>{cat.name}</span>
                  <ArrowRight size={14} />
                </Link>
              ))}
            </div>

            <div className="mobile-menu-tools">
              <div className="mobile-section-title">Account &amp; Portals</div>
              {session?.authenticated ? (
                <>
                  <Link
                    href={accountHref}
                    className="mobile-tool-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    <UserCheck size={16} /> My Account ({session.displayName || session.email})
                  </Link>
                  {session.availablePortals?.includes("seller") && accountHref !== "/seller/dashboard" && (
                    <Link
                      href="/seller/dashboard"
                      className="mobile-tool-link"
                      onClick={() => setMenuOpen(false)}
                    >
                      <Store size={16} /> Switch to Jeweller Portal
                    </Link>
                  )}
                  {session.availablePortals?.includes("admin") && accountHref !== "/admin/dashboard" && (
                    <Link
                      href="/admin/dashboard"
                      className="mobile-tool-link"
                      onClick={() => setMenuOpen(false)}
                    >
                      <ShieldCheck size={16} /> Switch to Admin Console
                    </Link>
                  )}
                  {accountHref !== "/customer/account" && (
                    <Link
                      href="/customer/account"
                      className="mobile-tool-link"
                      onClick={() => setMenuOpen(false)}
                    >
                      <User size={16} /> Customer Portal
                    </Link>
                  )}
                  <Link
                    href="/customer/wishlist"
                    className="mobile-tool-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Heart size={16} /> Saved Wishlist ({favorites.length})
                  </Link>
                  <Link
                    href="/customer/bookings"
                    className="mobile-tool-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    <MessageSquareText size={16} /> My Quotations &amp; Enquiries
                  </Link>
                  <button
                    type="button"
                    className="mobile-tool-link"
                    style={{
                      width: "100%",
                      textAlign: "left",
                      background: "none",
                      border: 0,
                      color: "var(--red)",
                    }}
                    onClick={handleSignOut}
                  >
                    <LogOut size={16} /> Sign Out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="mobile-tool-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    <User size={16} /> Customer Sign In
                  </Link>
                  <Link
                    href="/register"
                    className="mobile-tool-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    Create Customer Account
                  </Link>
                  <Link
                    href="/seller/login"
                    className="mobile-tool-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Store size={16} /> Jeweller Portal Login
                  </Link>
                </>
              )}
              <button
                type="button"
                className="mobile-tool-link"
                style={{ width: "100%", textAlign: "left", background: "none", border: 0 }}
                onClick={() => {
                  setMenuOpen(false);
                  setCartDrawerOpen(true);
                }}
              >
                <ShoppingBag size={16} /> Open Shopping Bag ({cartCount})
              </button>
              <button
                type="button"
                className="mobile-tool-link"
                style={{ width: "100%", textAlign: "left", background: "none", border: 0 }}
                onClick={() => {
                  setMenuOpen(false);
                  setSavedDrawerOpen(true);
                }}
              >
                <Heart size={16} /> Open Saved Drawer ({favorites.length})
              </button>
            </div>
          </div>
        )}
      </header>

      <SavedDrawer />
      <CartDrawer />
    </>
  );
}
