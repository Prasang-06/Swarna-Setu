"use client";

import { openCookiePreferences } from "@/lib/consent/cookie-consent";

export function CookiePreferencesTrigger() {
  return (
    <button
      type="button"
      className="button button--light button--sm"
      style={{ marginTop: 6 }}
      onClick={() => openCookiePreferences()}
    >
      Manage Cookie Preferences
    </button>
  );
}
