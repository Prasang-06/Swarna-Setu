import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

const mockSignInWithPassword = vi.fn();
const mockSignUp = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
      signUp: mockSignUp,
    },
  })),
}));

vi.mock("@/lib/db", () => ({
  db: {
    profile: {
      findFirst: vi.fn(async () => null),
    },
  },
}));

vi.mock("@/lib/security/anti-spam", () => ({
  assertHoneypotClean: vi.fn(),
  enforceActionRateLimit: vi.fn(async () => undefined),
  verifyOptionalTurnstileToken: vi.fn(async () => ({ verified: true })),
}));

import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  isSupabaseServiceUnavailableError,
  mapDatabaseError,
} from "@/lib/errors/db-error-mapper";
import {
  checkAuthServiceHealthAction,
  registerCustomerAction,
  signInWithPortalAction,
} from "@/actions/auth";

describe("Auth service reachability & connection error classification", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-public-anon-placeholder";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  });

  it("classifies connection/fetch failures without misclassifying invalid credentials", () => {
    expect(
      isSupabaseServiceUnavailableError({
        name: "AuthRetryableFetchError",
        message: "fetch failed",
        status: 0,
      })
    ).toBe(true);

    expect(
      isSupabaseServiceUnavailableError({
        message: "TypeError: fetch failed",
        cause: { code: "ECONNREFUSED" },
      })
    ).toBe(true);

    expect(isSupabaseServiceUnavailableError({ status: 503, message: "Service Unavailable" })).toBe(true);

    expect(
      isSupabaseServiceUnavailableError({
        name: "AuthApiError",
        message: "Invalid login credentials",
        status: 400,
      })
    ).toBe(false);

    const mapped = mapDatabaseError(
      Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } })
    );
    expect(mapped.code).toBe("AUTH_SERVICE_UNAVAILABLE");
    expect(mapped.statusCode).toBe(503);
  });

  it("checkAuthServiceHealthAction detects missing config, refused connections, and healthy auth", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const missingRes = await checkAuthServiceHealthAction();
    expect(missingRes.success).toBe(false);
    if (!missingRes.success) {
      expect(missingRes.error.code).toBe("AUTH_NOT_CONFIGURED");
    }

    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );
    const offlineRes = await checkAuthServiceHealthAction();
    expect(offlineRes.success).toBe(false);
    if (!offlineRes.success) {
      expect(offlineRes.error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
      expect(offlineRes.error.message).toBe(AUTH_SERVICE_UNAVAILABLE_MESSAGE);
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ name: "GoTrue" }), { status: 200 }))
    );
    const okRes = await checkAuthServiceHealthAction();
    expect(okRes.success).toBe(true);
    if (okRes.success) {
      expect(okRes.data.reachable).toBe(true);
    }
  });

  it("surfaces AUTH_SERVICE_UNAVAILABLE on sign-in and registration when Supabase is unreachable", async () => {
    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 },
    });

    const signInOffline = await signInWithPortalAction({
      email: "shopper@example.com",
      password: "Password123!",
      portal: "customer",
    });
    expect(signInOffline.success).toBe(false);
    if (!signInOffline.success) {
      expect(signInOffline.error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
      expect(signInOffline.error.message).toBe(AUTH_SERVICE_UNAVAILABLE_MESSAGE);
    }

    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { name: "AuthApiError", message: "Invalid login credentials", status: 400 },
    });

    const wrongPw = await signInWithPortalAction({
      email: "shopper@example.com",
      password: "WrongPassword!",
      portal: "customer",
    });
    expect(wrongPw.success).toBe(false);
    if (!wrongPw.success) {
      expect(wrongPw.error.code).toBe("UNAUTHORIZED");
    }

    mockSignUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 },
    });

    const regOffline = await registerCustomerAction({
      name: "Asha Rao",
      email: "asha.rao@example.com",
      phone: "9876543210",
      password: "Password123!",
    });
    expect(regOffline.success).toBe(false);
    if (!regOffline.success) {
      expect(regOffline.error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
    }
  });
});
