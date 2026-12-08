"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Gem,
  Heart,
  HelpCircle,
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
import { JewelleryImage } from "./ui/jewellery-image";
import { getSessionSummaryAction, signOutAction, type SessionSummary } from "@/actions/auth";
import { getSearchSuggestionsAction, getPublicAnnouncementConfigAction } from "@/actions/discovery";
import { getTaxonomyTreeAction } from "@/actions/taxonomy";
import { DEFAULT_ANNOUNCEMENT_ITEMS } from "@/lib/discovery/merchandising-config";
import {
  SESSION_UPDATED_EVENT,
  emitSessionUpdated,
  formatWeightGrams,
  getProductAttribute,
  getProductPathId,
  getProductPrimaryImage,
  getShopMonogram,
} from "@/lib/catalogue/formatters";
import {
  MAX_RECENT_SEARCHES,
  MEGA_MENU_ITEMS,
  PRICE_BUDGET_TIERS,
  RECENT_SEARCHES_STORAGE_KEY,
  SEARCH_INPUT_PLACEHOLDER,
  buildTaxonomyCountLookup,
} from "@/lib/discovery/navigation";
import type { DiscoverySearchSuggestionResult } from "@/lib/discovery/types";
import type { TaxonomyTreeRootNode } from "@/lib/taxonomy/types";

const EMPTY_SUGGESTIONS: DiscoverySearchSuggestionResult = {
  products: [],
  shops: [],
  categories: [],
  totalMatchingProducts: 0,
};

const QUICK_SEARCH_DISCOVERIES = [
  { label: "22K Gold", href: "/category/gold" },
  { label: "Diamonds", href: "/category/diamonds" },
  { label: "925 Silver", href: "/category/silver-jewellery" },
  { label: "Under ₹25K", href: "/search?maxPrice=25000" },
  { label: "Under ₹50K", href: "/collections/under-50k" },
  { label: "Shop by Jeweller", href: "/shops" },
];

export function SiteHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const { favorites, compareIds, cartCount, setSavedDrawerOpen, setCartDrawerOpen, showToast } = useDemoStore();

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [taxonomyRoots, setTaxonomyRoots] = useState<TaxonomyTreeRootNode[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [signInMenuOpen, setSignInMenuOpen] = useState(false);
  const [announcementIdx, setAnnouncementIdx] = useState(0);
  const [announcementEnabled, setAnnouncementEnabled] = useState(true);
  const [announcementItems, setAnnouncementItems] = useState(DEFAULT_ANNOUNCEMENT_ITEMS);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<DiscoverySearchSuggestionResult>(EMPTY_SUGGESTIONS);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [activeMegaMenuId, setActiveMegaMenuId] = useState<string | null>(null);
  const [expandedMobileGroupId, setExpandedMobileGroupId] = useState<string | null>("all-jewellery");

  const searchRef = useRef<HTMLFormElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const signInMenuRef = useRef<HTMLDivElement>(null);
  const megaMenuRef = useRef<HTMLDivElement>(null);
  const megaCloseTimerRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    getPublicAnnouncementConfigAction()
      .then((res) => {
        if (!active || !res.success) return;
        setAnnouncementEnabled(res.data.enabled);
        if (res.data.items.length > 0) {
          setAnnouncementItems(res.data.items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!announcementEnabled || announcementItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setAnnouncementIdx((prev) => (prev + 1) % announcementItems.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [announcementEnabled, announcementItems.length]);

  useEffect(() => {
    if (mobileSearchOpen) {
      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
    }
  }, [mobileSearchOpen]);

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
    try {
      const raw = window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setRecentSearches(
          parsed.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, MAX_RECENT_SEARCHES)
        );
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (signInMenuRef.current && !signInMenuRef.current.contains(e.target as Node)) {
        setSignInMenuOpen(false);
      }
      if (megaMenuRef.current && !megaMenuRef.current.contains(e.target as Node)) {
        setActiveMegaMenuId(null);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSearchFocused(false);
        setSignInMenuOpen(false);
        setActiveMegaMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const taxonomyCountMap = useMemo(
    () => buildTaxonomyCountLookup(taxonomyRoots),
    [taxonomyRoots]
  );

  const activeMegaItem = useMemo(
    () => MEGA_MENU_ITEMS.find((item) => item.id === activeMegaMenuId) ?? null,
    [activeMegaMenuId]
  );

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

  function persistRecentSearch(rawTerm: string) {
    const clean = rawTerm.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [
        clean,
        ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, MAX_RECENT_SEARCHES);
      try {
        window.localStorage.setItem(
          RECENT_SEARCHES_STORAGE_KEY,
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }

  function clearRecentSearches() {
    setRecentSearches([]);
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } catch {
      // Ignore storage delete errors
    }
  }

  function openMegaMenu(id: string) {
    if (megaCloseTimerRef.current) {
      window.clearTimeout(megaCloseTimerRef.current);
      megaCloseTimerRef.current = null;
    }
    setActiveMegaMenuId(id);
  }

  function scheduleCloseMegaMenu() {
    if (megaCloseTimerRef.current) {
      window.clearTimeout(megaCloseTimerRef.current);
    }
    megaCloseTimerRef.current = window.setTimeout(() => {
      setActiveMegaMenuId(null);
      megaCloseTimerRef.current = null;
    }, 150);
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    setSearchFocused(false);
    setMenuOpen(false);
    setMobileSearchOpen(false);
    setActiveMegaMenuId(null);
    if (!q) {
      router.push("/search");
      return;
    }
    persistRecentSearch(q);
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

  const closeSearchMenus = (recordTerm?: string) => {
    if (recordTerm) {
      persistRecentSearch(recordTerm);
    }
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setActiveMegaMenuId(null);
    setSearchQuery("");
  };

  const renderSearchDropdown = () => {
    if (!cleanQ) {
      return (
        <div className="search-dropdown-menu" role="listbox" aria-label="Search suggestions and recent searches">
          {recentSearches.length > 0 && (
            <div className="search-dropdown-section">
              <div className="search-dropdown-header-row">
                <span className="search-dropdown-header" style={{ padding: 0 }}>
                  Recent Searches
                </span>
                <button
                  type="button"
                  className="search-clear-history-btn"
                  onClick={clearRecentSearches}
                >
                  Clear
                </button>
              </div>
              <div className="search-cat-chips">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="facet-pill-btn"
                    onClick={() => {
                      persistRecentSearch(term);
                      closeSearchMenus();
                      router.push(`/search?q=${encodeURIComponent(term)}`);
                    }}
                  >
                    <Clock size={10} style={{ marginRight: 4, verticalAlign: "middle" }} />
                    {term}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="search-dropdown-section">
            <div className="search-dropdown-header">Popular Searches &amp; Budgets</div>
            <div className="search-cat-chips">
              {QUICK_SEARCH_DISCOVERIES.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="facet-pill-btn"
                  onClick={() => closeSearchMenus()}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      );
    }
    return (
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
                      onClick={() => closeSearchMenus(cleanQ)}
                    >
                      <Tag size={10} style={{ marginRight: 4, verticalAlign: "middle" }} />
                      {cat.name}
                      {typeof cat.productCount === "number" ? ` (${cat.productCount})` : ""}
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
                      onClick={() => closeSearchMenus(cleanQ)}
                    >
                      <JewelleryImage
                        src={getProductPrimaryImage(prod)}
                        alt={prod.title}
                        width={40}
                        height={40}
                        sizes="40px"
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
                    onClick={() => closeSearchMenus(cleanQ)}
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
                onClick={() => {
                  persistRecentSearch(cleanQ);
                  setSearchFocused(false);
                  setMobileSearchOpen(false);
                }}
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
              Try searching for &ldquo;Rings&rdquo;, &ldquo;Mangalsutra&rdquo;,
              &ldquo;Diamond&rdquo; or a Nagpur showroom
            </small>
          </div>
        )}
      </div>
    );
  };

  const activeAnnouncementList =
    announcementItems.length > 0 ? announcementItems : DEFAULT_ANNOUNCEMENT_ITEMS;
  const currentMobileAnnouncement =
    activeAnnouncementList[announcementIdx % activeAnnouncementList.length];

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      {announcementEnabled && (
        <div className="announcement-strip">
          <div className="container-wide announcement-inner announcement-desktop">
            <div className="announcement-badges">
              {activeAnnouncementList.slice(0, 3).map((item, idx) => (
                <span key={`${item.text}-${idx}`} style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  {idx > 0 && <span className="announcement-divider">·</span>}
                  {item.href ? (
                    <Link
                      href={item.href}
                      className={idx === 0 ? "announcement-badge" : "announcement-link"}
                    >
                      {idx === 0 && <ShieldCheck size={12} aria-hidden="true" />}
                      <span>{item.text}</span>
                    </Link>
                  ) : (
                    <span className={idx === 0 ? "announcement-badge" : ""}>
                      {idx === 0 && <ShieldCheck size={12} aria-hidden="true" />}
                      <span>{item.text}</span>
                    </span>
                  )}
                </span>
              ))}
            </div>
            <Link href="/shops" className="announcement-location">
              <MapPin size={11} aria-hidden="true" /> Verified Nagpur Showrooms
            </Link>
          </div>
          <div className="container-wide announcement-mobile" aria-live="polite">
            {currentMobileAnnouncement.href ? (
              <Link href={currentMobileAnnouncement.href} className="announcement-badge announcement-mobile-msg">
                <ShieldCheck size={12} aria-hidden="true" />
                <span>{currentMobileAnnouncement.text}</span>
              </Link>
            ) : (
              <span className="announcement-badge announcement-mobile-msg">
                <ShieldCheck size={12} aria-hidden="true" />
                <span>{currentMobileAnnouncement.text}</span>
              </span>
            )}
            <Link href="/shops" className="announcement-location">
              <MapPin size={11} aria-hidden="true" /> Nagpur
            </Link>
          </div>
        </div>
      )}

      <header className="site-header">
        <div className="site-header-main container-wide">
          <Link
            className="brand"
            href="/"
            aria-label="AURIVON home"
            onClick={() => {
              setMenuOpen(false);
              setMobileSearchOpen(false);
            }}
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
                placeholder={SEARCH_INPUT_PLACEHOLDER}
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

            {searchFocused && renderSearchDropdown()}
          </form>

          <div className="header-actions">
            <button
              type="button"
              className={`header-action-btn mobile-search-toggle ${mobileSearchOpen ? "is-active" : ""}`}
              onClick={() => {
                setMobileSearchOpen((prev) => !prev);
                setMenuOpen(false);
              }}
              aria-label={mobileSearchOpen ? "Close search" : "Search jewellery"}
              aria-expanded={mobileSearchOpen}
              title="Search"
            >
              {mobileSearchOpen ? <X size={18} /> : <Search size={18} />}
            </button>

            <button
              type="button"
              className="header-action-btn mobile-keep-action"
              onClick={() => {
                setMenuOpen(false);
                setMobileSearchOpen(false);
                setCartDrawerOpen(true);
              }}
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
              className="header-action-btn wishlist-btn desktop-only-action"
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
              className="header-action-btn desktop-only-action"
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
              className="header-action-btn desktop-only-action"
              title="Track your showroom enquiries"
            >
              <MessageSquareText size={18} />
              <span className="action-label">Enquiries</span>
            </Link>

            {session?.authenticated && (
              <span className="desktop-only-action" style={{ display: "inline-flex" }}>
                <NotificationBell portalHref={accountHref} />
              </span>
            )}

            <Link
              href={session?.authenticated ? accountHref : "/login"}
              className="header-action-btn mobile-account-action"
              title={
                session?.authenticated
                  ? `Signed in as ${session.displayName || session.email}`
                  : "Sign in to AURIVON"
              }
              aria-label={session?.authenticated ? `My Account (${firstName})` : "Sign in"}
              onClick={() => {
                setMenuOpen(false);
                setMobileSearchOpen(false);
              }}
            >
              {session?.authenticated ? (
                <UserCheck size={18} color="var(--gold-dark)" />
              ) : (
                <User size={18} />
              )}
            </Link>

            {session?.authenticated ? (
              <div className="desktop-only-action" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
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
              <div className="header-signin-wrap desktop-only-action" ref={signInMenuRef}>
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

            <span className="desktop-only-action" style={{ display: "inline-flex" }}>
              <ThemeToggle />
            </span>

            <button
              type="button"
              className="icon-button mobile-menu-button"
              onClick={() => {
                setMenuOpen((prev) => !prev);
                setMobileSearchOpen(false);
              }}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {/* Always-accessible compact mobile search bar (below 820px), hidden on auth & checkout focus screens */}
        {!["/login", "/register", "/forgot-password", "/reset-password", "/checkout", "/customer/login", "/customer/register"].some((p) =>
          pathname?.startsWith(p)
        ) && (
          <div className="mobile-quick-search-bar">
            <form onSubmit={handleSearchSubmit} className="container-wide">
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
                  type="search"
                  autoComplete="off"
                  placeholder={SEARCH_INPUT_PLACEHOLDER}
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search rings, necklaces, earrings, jewellers"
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
              {searchFocused && renderSearchDropdown()}
            </form>
          </div>
        )}

        {mobileSearchOpen && (
          <div className="mobile-search-panel">
            <form onSubmit={handleSearchSubmit} className="container-wide">
              <div className="search-field is-focused">
                <button
                  type="submit"
                  className="search-icon-btn"
                  aria-label="Search"
                  title="Search jewellery and showrooms"
                >
                  <Search size={15} className="search-icon" />
                </button>
                <input
                  ref={mobileSearchInputRef}
                  type="search"
                  autoComplete="off"
                  placeholder={SEARCH_INPUT_PLACEHOLDER}
                  value={searchQuery}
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
              {renderSearchDropdown()}
            </form>
          </div>
        )}

        <div
          className="mega-nav-wrapper"
          ref={megaMenuRef}
          onMouseLeave={scheduleCloseMegaMenu}
        >
          <nav className="header-categories-nav" aria-label="Jewellery categories and collections">
            <div className="container-wide categories-inner">
              {MEGA_MENU_ITEMS.map((item) => {
                const isOpen = activeMegaMenuId === item.id;
                return (
                  <div
                    key={item.id}
                    className="mega-nav-trigger-wrap"
                    onMouseEnter={() => openMegaMenu(item.id)}
                  >
                    <Link
                      href={item.href}
                      className={`category-nav-link ${item.isAccent ? "is-accent" : ""} ${isOpen ? "is-open" : ""}`}
                      aria-expanded={isOpen}
                      aria-haspopup="true"
                      onFocus={() => openMegaMenu(item.id)}
                      onClick={() => {
                        setActiveMegaMenuId(null);
                        setMenuOpen(false);
                      }}
                    >
                      {item.isAccent && <Sparkles size={12} className="accent-icon" />}
                      <span>{item.label}</span>
                      <ChevronDown size={11} className="mega-chevron" aria-hidden="true" />
                    </Link>
                  </div>
                );
              })}
            </div>
          </nav>

          {activeMegaItem && (
            <div
              className="mega-menu-panel"
              role="region"
              aria-label={`${activeMegaItem.label} navigation menu`}
              onMouseEnter={() => openMegaMenu(activeMegaItem.id)}
            >
              <div className="container-wide mega-menu-grid">
                <div className="mega-menu-columns">
                  {activeMegaItem.columns.map((col) => (
                    <div key={col.title} className="mega-menu-col">
                      <h3 className="mega-menu-col-title">{col.title}</h3>
                      <ul className="mega-menu-link-list">
                        {col.links.map((link) => {
                          const slugCount = link.taxonomySlug
                            ? taxonomyCountMap[link.taxonomySlug.toLowerCase()]
                            : undefined;
                          return (
                            <li key={`${link.label}-${link.href}`}>
                              <Link
                                href={link.href}
                                className="mega-menu-link"
                                onClick={() => setActiveMegaMenuId(null)}
                              >
                                <span>{link.label}</span>
                                {typeof slugCount === "number" && slugCount > 0 && (
                                  <span className="mega-menu-count">{slugCount}</span>
                                )}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="mega-menu-featured-card">
                  <span className="mega-featured-eyebrow">
                    {activeMegaItem.featuredCard.eyebrow}
                  </span>
                  <h4>{activeMegaItem.featuredCard.title}</h4>
                  <p>{activeMegaItem.featuredCard.description}</p>
                  <Link
                    href={activeMegaItem.featuredCard.href}
                    className="button button--gold button--sm"
                    onClick={() => setActiveMegaMenuId(null)}
                  >
                    {activeMegaItem.featuredCard.ctaLabel} <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>

        {menuOpen && (
          <div className="mobile-menu-drawer" aria-label="Mobile navigation drawer">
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
                  placeholder={SEARCH_INPUT_PLACEHOLDER}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search jewellery and showrooms"
                />
              </div>
            </form>

            <div className="mobile-category-list">
              <div className="mobile-section-title">Browse by Material &amp; Category</div>
              {MEGA_MENU_ITEMS.map((group) => {
                const isExpanded = expandedMobileGroupId === group.id;
                const flatLinks = group.columns.flatMap((col) => col.links);
                return (
                  <div key={group.id} className="mobile-accordion-group">
                    <div className="mobile-accordion-head">
                      <Link
                        href={group.href}
                        className="mobile-accordion-title-link"
                        onClick={() => setMenuOpen(false)}
                      >
                        {group.label}
                      </Link>
                      <button
                        type="button"
                        className="mobile-accordion-toggle"
                        aria-expanded={isExpanded}
                        aria-label={`Toggle ${group.label} submenu`}
                        onClick={() =>
                          setExpandedMobileGroupId(isExpanded ? null : group.id)
                        }
                      >
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                    </div>
                    {isExpanded && (
                      <div className="mobile-accordion-links">
                        {flatLinks.map((link) => (
                          <Link
                            key={`mob-${group.id}-${link.label}`}
                            href={link.href}
                            className="mobile-accordion-sublink"
                            onClick={() => setMenuOpen(false)}
                          >
                            <span>{link.label}</span>
                            <ArrowRight size={12} />
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div>
              <div className="mobile-section-title">Shop by Budget</div>
              <div className="mobile-budget-pills">
                {PRICE_BUDGET_TIERS.map((tier) => (
                  <Link
                    key={tier.slug}
                    href={tier.href}
                    className="facet-pill-btn"
                    onClick={() => setMenuOpen(false)}
                  >
                    {tier.shortLabel}
                  </Link>
                ))}
              </div>
            </div>

            <div className="mobile-menu-tools">
              <div className="mobile-section-title">Jewellers, Account &amp; Support</div>
              <Link
                href="/shops"
                className="mobile-tool-link"
                onClick={() => setMenuOpen(false)}
              >
                <Store size={16} /> Verified Jewellers Directory
              </Link>
              <Link
                href="/help"
                className="mobile-tool-link"
                onClick={() => setMenuOpen(false)}
              >
                <HelpCircle size={16} /> Help Centre &amp; Buying Guides
              </Link>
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
              <Link
                href="/compare"
                className="mobile-tool-link"
                onClick={() => setMenuOpen(false)}
              >
                <Scale size={16} /> Compare Specifications ({compareIds.length})
              </Link>
              <Link
                href="/custom-request"
                className="mobile-tool-link"
                onClick={() => setMenuOpen(false)}
              >
                <Sparkles size={16} /> Custom Jewellery Studio
              </Link>
              <div className="mobile-tool-link" style={{ justifyContent: "space-between", paddingTop: 10 }}>
                <span>Appearance Theme</span>
                <ThemeToggle />
              </div>
            </div>
          </div>
        )}
      </header>

      <SavedDrawer />
      <CartDrawer />
    </>
  );
}
