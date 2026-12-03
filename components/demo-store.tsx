"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getSessionSummaryAction } from "@/actions/auth";
import {
  clearMyRecentlyViewedAction,
  getMyRecentlyViewedAction,
  getMyWishlistAction,
  recordRecentlyViewedAction,
  syncGuestRecentlyViewedAction,
  syncGuestWishlistAction,
  toggleWishlistAction,
} from "@/actions/discovery";
import { SESSION_UPDATED_EVENT } from "@/lib/catalogue/formatters";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import {
  MAX_COMPARE_PRODUCTS,
  MAX_RECENTLY_VIEWED_ITEMS,
  UUID_REGEX,
} from "@/lib/discovery/schemas";

export interface CartItemEntry {
  productId: string;
  quantity: number;
  selectedOption?: string;
}

type UiPrefsShape = {
  compareIds: string[];
  favorites: string[];
  recentlyViewedIds: string[];
  cartItems: CartItemEntry[];
  cartCount: number;
  isAuthenticatedUser: boolean;
  wishlistSyncing: boolean;
  hydrated: boolean;
  savedDrawerOpen: boolean;
  setSavedDrawerOpen: (open: boolean) => void;
  cartDrawerOpen: boolean;
  setCartDrawerOpen: (open: boolean) => void;
  toast: { message: string; type: "success" | "error" | "info" } | null;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
  toggleFavorite: (id: string) => void;
  setFavoritesFromServer: (ids: string[]) => void;
  toggleCompare: (id: string) => void;
  clearCompare: () => void;
  recordRecentlyViewed: (id: string) => void;
  clearRecentlyViewed: () => void;
  addToCart: (productId: string, quantity?: number, selectedOption?: string, openDrawer?: boolean) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
};

const LEGACY_STORAGE_KEY = "swarnasetu-ui-prefs-v1";
const LEGACY_RECENT_KEY = "swarnasetu_recently_viewed_v1";
const GUEST_WISHLIST_KEY = "swarnasetu-guest-wishlist-v1";
const GUEST_RECENT_KEY = "swarnasetu-recently-viewed-v1";
const COMPARE_IDS_KEY = "swarnasetu-compare-ids-v1";
const CART_STORAGE_KEY = "aurivon-cart-v1";

const StoreContext = createContext<UiPrefsShape | null>(null);

function readUuidArrayStorage(key: string, maxLen: number): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && UUID_REGEX.test(item) && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
      if (out.length >= maxLen) break;
    }
    return out;
  } catch {
    return [];
  }
}

function writeUuidArrayStorage(key: string, ids: string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

function migrateLegacyGuestStorage(): {
  guestWishlist: string[];
  guestRecent: string[];
  compareIds: string[];
} {
  let compareIds = readUuidArrayStorage(COMPARE_IDS_KEY, MAX_COMPARE_PRODUCTS);
  let guestWishlist = readUuidArrayStorage(GUEST_WISHLIST_KEY, 50);
  let guestRecent = readUuidArrayStorage(GUEST_RECENT_KEY, MAX_RECENTLY_VIEWED_ITEMS);

  try {
    const rawLegacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy);
      if (guestWishlist.length === 0 && Array.isArray(parsed?.favorites)) {
        guestWishlist = parsed.favorites.filter(
          (x: unknown): x is string => typeof x === "string" && UUID_REGEX.test(x)
        );
        writeUuidArrayStorage(GUEST_WISHLIST_KEY, guestWishlist);
      }
      if (compareIds.length === 0 && Array.isArray(parsed?.compareIds)) {
        compareIds = parsed.compareIds
          .filter((x: unknown): x is string => typeof x === "string" && UUID_REGEX.test(x))
          .slice(0, MAX_COMPARE_PRODUCTS);
        writeUuidArrayStorage(COMPARE_IDS_KEY, compareIds);
      }
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }

    const rawLegacyRecent = window.localStorage.getItem(LEGACY_RECENT_KEY);
    if (rawLegacyRecent) {
      if (guestRecent.length === 0) {
        const parsedRecent = JSON.parse(rawLegacyRecent);
        if (Array.isArray(parsedRecent)) {
          guestRecent = parsedRecent
            .filter((x: unknown): x is string => typeof x === "string" && UUID_REGEX.test(x))
            .slice(0, MAX_RECENTLY_VIEWED_ITEMS);
          writeUuidArrayStorage(GUEST_RECENT_KEY, guestRecent);
        }
      }
      window.localStorage.removeItem(LEGACY_RECENT_KEY);
    }
  } catch {
    // Ignore legacy storage corruption
  }

  return { guestWishlist, guestRecent, compareIds };
}

function readCartStorage(): CartItemEntry[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: CartItemEntry[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof item.productId === "string" &&
        UUID_REGEX.test(item.productId) &&
        !seen.has(item.productId)
      ) {
        seen.add(item.productId);
        const qty = Math.min(10, Math.max(1, Number(item.quantity) || 1));
        out.push({
          productId: item.productId,
          quantity: qty,
          selectedOption: typeof item.selectedOption === "string" ? item.selectedOption : undefined,
        });
      }
      if (out.length >= 25) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const [favorites, setFavorites] = useState<string[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>([]);
  const [cartItems, setCartItems] = useState<CartItemEntry[]>([]);
  const [isAuthenticatedUser, setIsAuthenticatedUser] = useState(false);
  const [wishlistSyncing, setWishlistSyncing] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [toast, setToast] = useState<UiPrefsShape["toast"]>(null);

  const authUserIdRef = useRef<string | null>(null);
  const favoritesRef = useRef<string[]>([]);
  favoritesRef.current = favorites;

  const showToast = useCallback(
    (message: string, type: "success" | "error" | "info" = "success") => {
      setToast({ message, type });
      window.setTimeout(() => {
        setToast((current) => (current?.message === message ? null : current));
      }, 3800);
    },
    []
  );

  const syncWithCurrentSession = useCallback(async () => {
    const { guestWishlist, guestRecent, compareIds: storedCompare } =
      migrateLegacyGuestStorage();

    setCompareIds((curr) => (curr.length > 0 ? curr : storedCompare));
    setCartItems((curr) => (curr.length > 0 ? curr : readCartStorage()));

    try {
      const sessionRes = await getSessionSummaryAction();
      const session = sessionRes.success ? sessionRes.data : null;

      if (session?.authenticated && session.userId) {
        const prevUserId = authUserIdRef.current;
        const isUserChange = prevUserId !== null && prevUserId !== session.userId;
        authUserIdRef.current = session.userId;
        setIsAuthenticatedUser(true);

        // Clear guest keys immediately to prevent any cross-account leakage
        window.localStorage.removeItem(GUEST_WISHLIST_KEY);
        window.localStorage.removeItem(GUEST_RECENT_KEY);

        setWishlistSyncing(true);
        if (isUserChange) {
          setFavorites([]);
          setRecentlyViewedIds([]);
        }

        const shouldMergeGuest = prevUserId === null;
        const [wishRes, recentRes] = await Promise.all([
          shouldMergeGuest && guestWishlist.length > 0
            ? syncGuestWishlistAction(guestWishlist)
            : getMyWishlistAction(),
          shouldMergeGuest && guestRecent.length > 0
            ? syncGuestRecentlyViewedAction(guestRecent)
            : getMyRecentlyViewedAction({ limit: MAX_RECENTLY_VIEWED_ITEMS }),
        ]);

        if (wishRes.success) {
          setFavorites(wishRes.data.activeIds);
          if (wishRes.data.unavailableRemovedCount > 0) {
            showToast(
              `${wishRes.data.unavailableRemovedCount} unavailable item${
                wishRes.data.unavailableRemovedCount > 1 ? "s were" : " was"
              } removed from your saved wishlist.`,
              "info"
            );
          }
        }
        if (recentRes.success) {
          setRecentlyViewedIds(recentRes.data.items.map((p) => p.id));
        }
        setWishlistSyncing(false);
      } else {
        const wasAuthenticated = authUserIdRef.current !== null;
        authUserIdRef.current = null;
        setIsAuthenticatedUser(false);

        if (wasAuthenticated) {
          // Signed out: reset in-memory and local guest keys cleanly so no account data lingers
          window.localStorage.removeItem(GUEST_WISHLIST_KEY);
          window.localStorage.removeItem(GUEST_RECENT_KEY);
          setFavorites([]);
          setRecentlyViewedIds([]);
        } else {
          setFavorites(guestWishlist);
          setRecentlyViewedIds(guestRecent);
        }
      }
    } catch {
      if (!authUserIdRef.current) {
        setFavorites(guestWishlist);
        setRecentlyViewedIds(guestRecent);
      }
      setWishlistSyncing(false);
    } finally {
      setHydrated(true);
    }
  }, [showToast]);

  useEffect(() => {
    void syncWithCurrentSession();
    const onSessionUpdate = () => {
      void syncWithCurrentSession();
    };
    window.addEventListener(SESSION_UPDATED_EVENT, onSessionUpdate);
    return () => {
      window.removeEventListener(SESSION_UPDATED_EVENT, onSessionUpdate);
    };
  }, [syncWithCurrentSession]);

  useEffect(() => {
    if (!hydrated) return;
    writeUuidArrayStorage(COMPARE_IDS_KEY, compareIds);
  }, [compareIds, hydrated]);

  useEffect(() => {
    if (!hydrated || authUserIdRef.current !== null) return;
    writeUuidArrayStorage(GUEST_WISHLIST_KEY, favorites);
  }, [favorites, hydrated]);

  useEffect(() => {
    if (!hydrated || authUserIdRef.current !== null) return;
    writeUuidArrayStorage(GUEST_RECENT_KEY, recentlyViewedIds);
  }, [recentlyViewedIds, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [cartItems, hydrated]);

  const setFavoritesFromServer = useCallback((ids: string[]) => {
    setFavorites(ids);
  }, []);

  const toggleFavorite = useCallback(
    (id: string) => {
      if (!UUID_REGEX.test(id)) return;
      const wasSaved = favoritesRef.current.includes(id);

      if (authUserIdRef.current) {
        setFavorites((curr) =>
          curr.includes(id) ? curr.filter((x) => x !== id) : [id, ...curr]
        );
        void toggleWishlistAction(id).then((res) => {
          if (res.success) {
            setFavorites(res.data.activeIds);
            if (res.data.isWishlisted) {
              trackClientAnalyticsEvent({ eventName: "wishlist_add", productId: id });
            }
            showToast(
              res.data.isWishlisted
                ? "Saved to your wishlist."
                : "Removed from your saved wishlist.",
              "info"
            );
          } else {
            setFavorites((curr) =>
              wasSaved ? [id, ...curr.filter((x) => x !== id)] : curr.filter((x) => x !== id)
            );
            showToast(res.error.message || "Could not update your wishlist.", "error");
          }
        });
        return;
      }

      setFavorites((current) => {
        const exists = current.includes(id);
        if (!exists) {
          trackClientAnalyticsEvent({ eventName: "wishlist_add", productId: id });
        }
        showToast(
          exists ? "Removed from your saved wishlist." : "Saved to your wishlist.",
          "info"
        );
        return exists ? current.filter((x) => x !== id) : [id, ...current];
      });
    },
    [showToast]
  );

  const toggleCompare = useCallback(
    (id: string) => {
      if (!UUID_REGEX.test(id)) return;
      setCompareIds((current) => {
        const exists = current.includes(id);
        if (exists) {
          showToast("Removed from comparison matrix.", "info");
          return current.filter((x) => x !== id);
        }
        if (current.length >= MAX_COMPARE_PRODUCTS) {
          showToast(
            "You can compare up to 4 jewellery pieces simultaneously.",
            "error"
          );
          return current;
        }
        showToast("Added to comparison matrix.", "success");
        return [...current, id];
      });
    },
    [showToast]
  );

  const clearCompare = useCallback(() => {
    setCompareIds([]);
    showToast("Comparison list cleared.", "info");
  }, [showToast]);

  const recordRecentlyViewed = useCallback((id: string) => {
    if (!UUID_REGEX.test(id)) return;
    setRecentlyViewedIds((current) =>
      [id, ...current.filter((x) => x !== id)].slice(0, MAX_RECENTLY_VIEWED_ITEMS)
    );
    if (authUserIdRef.current) {
      void recordRecentlyViewedAction(id);
    }
  }, []);

  const clearRecentlyViewed = useCallback(() => {
    setRecentlyViewedIds([]);
    if (authUserIdRef.current) {
      void clearMyRecentlyViewedAction().then((res) => {
        if (res.success) {
          showToast("Recently viewed history cleared.", "info");
        }
      });
    } else {
      window.localStorage.removeItem(GUEST_RECENT_KEY);
      showToast("Recently viewed history cleared.", "info");
    }
  }, [showToast]);

  const addToCart = useCallback(
    (
      productId: string,
      quantity: number = 1,
      selectedOption?: string,
      openDrawer: boolean = false
    ) => {
      if (!UUID_REGEX.test(productId)) return;
      const safeQty = Math.min(10, Math.max(1, Math.round(quantity) || 1));
      setCartItems((prev) => {
        const idx = prev.findIndex((i) => i.productId === productId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            quantity: Math.min(10, next[idx].quantity + safeQty),
            selectedOption: selectedOption || next[idx].selectedOption,
          };
          return next;
        }
        return [...prev, { productId, quantity: safeQty, selectedOption }];
      });
      trackClientAnalyticsEvent({
        eventName: "add_to_cart",
        productId,
        metadata: { quantity: safeQty },
      });
      showToast("Added to your shopping bag.", "success");
      if (openDrawer) {
        setCartDrawerOpen(true);
      }
    },
    [showToast]
  );

  const updateCartQuantity = useCallback((productId: string, quantity: number) => {
    if (!UUID_REGEX.test(productId)) return;
    if (quantity <= 0) {
      setCartItems((prev) => prev.filter((i) => i.productId !== productId));
      return;
    }
    const safeQty = Math.min(10, Math.max(1, Math.round(quantity)));
    setCartItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, quantity: safeQty } : i))
    );
  }, []);

  const removeFromCart = useCallback(
    (productId: string) => {
      if (!UUID_REGEX.test(productId)) return;
      setCartItems((prev) => prev.filter((i) => i.productId !== productId));
      showToast("Removed from your shopping bag.", "info");
    },
    [showToast]
  );

  const clearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const value = useMemo<UiPrefsShape>(
    () => ({
      compareIds,
      favorites,
      recentlyViewedIds,
      cartItems,
      cartCount,
      isAuthenticatedUser,
      wishlistSyncing,
      hydrated,
      savedDrawerOpen,
      setSavedDrawerOpen,
      cartDrawerOpen,
      setCartDrawerOpen,
      toast,
      showToast,
      toggleFavorite,
      setFavoritesFromServer,
      toggleCompare,
      clearCompare,
      recordRecentlyViewed,
      clearRecentlyViewed,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
    }),
    [
      compareIds,
      favorites,
      recentlyViewedIds,
      cartItems,
      cartCount,
      isAuthenticatedUser,
      wishlistSyncing,
      hydrated,
      savedDrawerOpen,
      cartDrawerOpen,
      toast,
      showToast,
      toggleFavorite,
      setFavoritesFromServer,
      toggleCompare,
      clearCompare,
      recordRecentlyViewed,
      clearRecentlyViewed,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
    ]
  );

  return (
    <StoreContext.Provider value={value}>
      {children}
      {toast && (
        <div
          className={`toast toast--visible toast--${toast.type}`}
          role="status"
          aria-live="polite"
        >
          <span className="toast-dot" aria-hidden="true" />
          <span>{toast.message}</span>
        </div>
      )}
    </StoreContext.Provider>
  );
}

export function useDemoStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error("useDemoStore must be used inside DemoStoreProvider");
  }
  return ctx;
}

export const formatMoney = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value || 0);

export const niceDate = (value: string) => {
  try {
    return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
  } catch {
    return value;
  }
};
