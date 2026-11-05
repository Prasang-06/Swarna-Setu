import { describe, it, expect } from "vitest";
import { validateServerEnv } from "@/lib/env.server";
import { validateClientEnv } from "@/lib/env.client";

describe("Module 01: Foundation & Environment Validation Suite", () => {
  describe("Harness Sanity", () => {
    it("1. Node runtime and Vitest test runner execute cleanly", () => {
      expect(true).toBe(true);
      expect(process.version).toBeDefined();
    });
  });

  describe("Server Environment Validation (Pure & Isolated)", () => {
    it("2. Positive: Valid development environment parses successfully", () => {
      const mockEnv = {
        NODE_ENV: "development",
        APP_URL: "http://localhost:3000",
      };
      const parsed = validateServerEnv(mockEnv);
      expect(parsed.NODE_ENV).toBe("development");
      expect(parsed.APP_URL).toBe("http://localhost:3000");
    });

    it("3. Positive: Valid production environment parses successfully when APP_URL is provided", () => {
      const mockEnv = {
        NODE_ENV: "production",
        APP_URL: "https://swarnasetu.com",
      };
      const parsed = validateServerEnv(mockEnv);
      expect(parsed.NODE_ENV).toBe("production");
      expect(parsed.APP_URL).toBe("https://swarnasetu.com");
    });

    it("4. Positive: Production environment parses successfully when optional APP_URL is omitted", () => {
      const mockEnv = {
        NODE_ENV: "production",
      };
      const parsed = validateServerEnv(mockEnv);
      expect(parsed.NODE_ENV).toBe("production");
      expect(parsed.APP_URL).toBeUndefined();
    });

    it("5. Negative: validateServerEnv throws when NODE_ENV is missing", () => {
      const mockEnv = { APP_URL: "http://localhost:3000" };
      expect(() => validateServerEnv(mockEnv)).toThrowError(/NODE_ENV is strictly required/);
    });

    it("6. Negative: validateServerEnv throws when NODE_ENV is an invalid enum", () => {
      const mockEnv = { NODE_ENV: "staging_invalid" };
      expect(() => validateServerEnv(mockEnv)).toThrowError(/NODE_ENV is strictly required/);
    });

    it("7. Negative: validateServerEnv throws on malformed APP_URL format", () => {
      const mockEnv = {
        NODE_ENV: "development",
        APP_URL: "not-a-valid-url",
      };
      expect(() => validateServerEnv(mockEnv)).toThrowError(/APP_URL must be a valid URL/);
    });
  });

  describe("Client Environment Validation & Secret Isolation", () => {
    it("8. Positive: Valid NEXT_PUBLIC_APP_URL parses successfully", () => {
      const mockEnv = {
        NEXT_PUBLIC_APP_URL: "https://swarnasetu.com",
      };
      const parsed = validateClientEnv(mockEnv);
      expect(parsed.NEXT_PUBLIC_APP_URL).toBe("https://swarnasetu.com");
    });

    it("9. Negative: validateClientEnv throws on invalid client URL format", () => {
      const mockEnv = {
        NEXT_PUBLIC_APP_URL: "ftp-invalid-scheme",
      };
      expect(() => validateClientEnv(mockEnv)).toThrowError(/NEXT_PUBLIC_APP_URL must be a valid URL/);
    });

    it("10. Security Boundary: Client validator ignores and never outputs server-only keys", () => {
      const mockEnvWithSecrets = {
        NEXT_PUBLIC_APP_URL: "https://swarnasetu.com",
        SUPABASE_SERVICE_ROLE_KEY: "super-secret-key-that-must-not-leak",
        DATABASE_URL: "postgres://user:pass@localhost:5432/db",
      };

      const parsed = validateClientEnv(mockEnvWithSecrets);

      // Type-safe property-presence assertions without 'as any'
      expect("SUPABASE_SERVICE_ROLE_KEY" in parsed).toBe(false);
      expect("DATABASE_URL" in parsed).toBe(false);

      // Exhaustive key inspection verifying strict isolation
      const parsedKeys = Object.keys(parsed);
      expect(parsedKeys).toContain("NEXT_PUBLIC_APP_URL");
      expect(parsedKeys).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(parsedKeys).not.toContain("DATABASE_URL");
      expect(parsedKeys.every((key) => key.startsWith("NEXT_PUBLIC_"))).toBe(true);
    });
  });
});

