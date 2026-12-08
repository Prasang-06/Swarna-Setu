import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Creates an SSR Supabase client for Server Components, Server Actions,
 * and Route Handlers with secure cookie persistence.
 *
 * STRICT SECURITY INVARIANT:
 * This module is server-only and must never enter browser client bundles.
 */
export interface SetCookieItem {
  name: string;
  value: string;
  options: any;
}

export async function createClient(onSetCookie?: (item: SetCookieItem) => void) {
  let cookieStore: any;
  try {
    cookieStore = await cookies();
  } catch {
    cookieStore = {
      getAll: () => [],
      set: () => {},
    };
  }

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim() ||
    (process.env.NODE_ENV === "production" ? "" : "http://127.0.0.1:54321");
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required in production.");
    }
    if (process.env.NODE_ENV === "test" || process.env.VITEST) {
      // Offline vitest harness fallback with safe non-secret test token
      return createServerClient(supabaseUrl || "http://127.0.0.1:54321", "test-anon-key-offline-only", {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              if (onSetCookie) onSetCookie({ name, value, options });
            });
          },
        },
      });
    }
    throw new Error("[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required for Supabase server client initialization.");
  }

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
            if (onSetCookie) {
              onSetCookie({ name, value, options });
            }
          });
        } catch {
          // The `setAll` method was called from a Server Component.
          // This is expected and safe when middleware is handling session refresh.
          if (onSetCookie) {
            cookiesToSet.forEach(({ name, value, options }) => {
              onSetCookie({ name, value, options });
            });
          }
        }
      },
    },
  });
}
