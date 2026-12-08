"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  isSupabasePublicConfigured,
  normalizeSupabaseConfigError,
  SUPABASE_CONFIG_FRIENDLY_MESSAGE,
} from "@/lib/supabase/config";
import { checkAuthServiceHealthAction, type PortalType } from "@/actions/auth";

interface GoogleSignInButtonProps {
  portal: PortalType;
  returnUrl?: string | null;
  label?: string;
  theme?: "light" | "dark" | "gold";
  disabled?: boolean;
  onError?: (error: string) => void;
}

export function GoogleSignInButton({
  portal,
  returnUrl,
  label = "Continue with Google",
  theme = "light",
  disabled = false,
  onError,
}: GoogleSignInButtonProps) {
  const [loading, setLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  function reportError(message: string) {
    if (onError) {
      onError(message);
    } else {
      setInlineError(message);
    }
  }

  async function handleGoogleSignIn() {
    try {
      setInlineError(null);
      if (!isSupabasePublicConfigured() && process.env.NODE_ENV === "production") {
        reportError(SUPABASE_CONFIG_FRIENDLY_MESSAGE);
        return;
      }

      setLoading(true);

      const health = await checkAuthServiceHealthAction();
      if (!health.success) {
        setLoading(false);
        reportError(health.error.message);
        return;
      }

      const supabase = createClient();

      const origin =
        typeof window !== "undefined" && window.location.origin
          ? window.location.origin
          : process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

      // Bind requested portal & optional returnUrl in short-lived SameSite cookies (Secure on HTTPS)
      // and pass exact origin/auth/callback URL (without query params) so strict OAuth allowlists
      // (e.g. Supabase Redirect URLs) never strip portal intent or fall back to Site URL.
      if (typeof document !== "undefined") {
        const secureAttr = window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `aurivon_oauth_portal=${encodeURIComponent(portal)}; Max-Age=600; Path=/; SameSite=Lax${secureAttr}`;
        if (returnUrl && returnUrl.startsWith("/") && !returnUrl.startsWith("//")) {
          document.cookie = `aurivon_oauth_return_url=${encodeURIComponent(returnUrl)}; Max-Age=600; Path=/; SameSite=Lax${secureAttr}`;
        } else {
          document.cookie = `aurivon_oauth_return_url=; Max-Age=0; Path=/; SameSite=Lax${secureAttr}`;
        }
      }

      const callbackUrl = new URL("/auth/callback", origin);

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
          queryParams: {
            access_type: "offline",
            prompt: "consent",
          },
        },
      });

      if (error) {
        setLoading(false);
        reportError(error.message || "Failed to initiate Google sign in.");
      }
    } catch (err: unknown) {
      setLoading(false);
      const configMsg = normalizeSupabaseConfigError(err);
      const errMsg =
        configMsg ||
        (err instanceof Error ? err.message : "An unexpected error occurred during Google sign in.");
      reportError(errMsg);
    }
  }

  // Theme styling configurations
  const themeStyles = {
    light: {
      background: "#ffffff",
      color: "#3c4043",
      border: "1px solid #dadce0",
      hoverBg: "#f8f9fa",
      boxShadow: "0 1px 2px rgba(60, 64, 67, 0.08)",
    },
    dark: {
      background: "#202124",
      color: "#e8eaed",
      border: "1px solid #3c4043",
      hoverBg: "#303134",
      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.5)",
    },
    gold: {
      background: "rgba(212, 170, 98, 0.08)",
      color: "#e8eaed",
      border: "1px solid rgba(212, 170, 98, 0.35)",
      hoverBg: "rgba(212, 170, 98, 0.16)",
      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.3)",
    },
  }[theme];

  return (
    <div style={{ width: "100%" }}>
      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={disabled || loading}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          width: "100%",
          minHeight: 46,
          padding: "0 16px",
          borderRadius: 8,
          fontSize: 13.5,
          fontWeight: 600,
          fontFamily: "inherit",
          cursor: disabled || loading ? "not-allowed" : "pointer",
          opacity: disabled || loading ? 0.7 : 1,
          transition: "all 0.15s ease-in-out",
          background: themeStyles.background,
          color: themeStyles.color,
          border: themeStyles.border,
          boxShadow: themeStyles.boxShadow,
        }}
        onMouseEnter={(e) => {
          if (!disabled && !loading) {
            e.currentTarget.style.background = themeStyles.hoverBg;
          }
        }}
        onMouseLeave={(e) => {
          if (!disabled && !loading) {
            e.currentTarget.style.background = themeStyles.background;
          }
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.04h3.88c2.28-2.09 3.66-5.17 3.66-9.14z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.04c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.24v3.13C3.26 21.36 7.34 24 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.28c-.24-.72-.38-1.49-.38-2.28s.14-1.56.38-2.28V6.59H1.24C.45 8.16 0 9.98 0 12s.45 3.84 1.24 5.41l4.04-3.13z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.24 6.59l4.04 3.13c.95-2.83 3.6-4.97 6.72-4.97z"
          />
        </svg>
        <span>{loading ? "Connecting to Google..." : label}</span>
      </button>
      {inlineError && (
        <p role="alert" style={{ margin: "8px 0 0", fontSize: 12, color: "var(--red)" }}>
          {inlineError}
        </p>
      )}
    </div>
  );
}
