"use client";

import Link from "next/link";
import { Award, Gem, Mail, MapPin, Phone, ShieldCheck, Store } from "lucide-react";
import { openCookiePreferences } from "@/lib/consent/cookie-consent";
import {
  FOOTER_NAVIGATION_COLUMNS,
  resolveConfiguredPublicSupport,
} from "@/lib/discovery/navigation";

export function SiteFooter({ compact = false }: { compact?: boolean } = {}) {
  const supportConfig = resolveConfiguredPublicSupport({
    NEXT_PUBLIC_SUPPORT_EMAIL: process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
    NEXT_PUBLIC_SUPPORT_PHONE: process.env.NEXT_PUBLIC_SUPPORT_PHONE,
    NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL: process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL,
    NEXT_PUBLIC_SOCIAL_FACEBOOK_URL: process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK_URL,
    NEXT_PUBLIC_SOCIAL_YOUTUBE_URL: process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE_URL,
  });

  if (compact) {
    return (
      <footer className="site-footer site-footer--compact">
        <div className="container-wide">
          <div className="footer-bottom" style={{ borderTop: "none", paddingTop: 18, paddingBottom: 18 }}>
            <span>&copy; {new Date().getFullYear()} AURIVON Marketplace Technologies Pvt. Ltd.</span>
            <div className="footer-legal-links">
              <Link href="/help">Help Centre</Link>
              <span aria-hidden="true">·</span>
              <Link href="/legal/about">About</Link>
              <span aria-hidden="true">·</span>
              <Link href="/legal/terms">Terms</Link>
              <span aria-hidden="true">·</span>
              <Link href="/legal/privacy">Privacy</Link>
              <span aria-hidden="true">·</span>
              <Link href="/legal/policies">Policies</Link>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => openCookiePreferences()}
              >
                Cookie Preferences
              </button>
              <span aria-hidden="true">·</span>
              <Link href="/legal/grievance">Grievance Desk</Link>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="site-footer">
      <div className="container-wide">
        <div className="footer-trust-grid">
          <div className="footer-trust-card">
            <span className="footer-trust-icon" aria-hidden="true"><Award size={20} /></span>
            <div>
              <strong>Platform-Verified Showrooms</strong>
              <p>Public discovery shows approved Nagpur jewellery houses whose showrooms have passed administrative KYC verification.</p>
            </div>
          </div>
          <div className="footer-trust-card">
            <span className="footer-trust-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
            <div>
              <strong>Direct Buy &amp; Showroom Quotations</strong>
              <p>Buy eligible artificial and non-gold pieces directly online or request itemized quotations for fine gold and custom jewellery.</p>
            </div>
          </div>
          <div className="footer-trust-card">
            <span className="footer-trust-icon" aria-hidden="true"><Store size={20} /></span>
            <div>
              <strong>Showroom Collection &amp; Home Delivery</strong>
              <p>Choose verified in-store counter handover or tracked showroom home delivery where configured by the seller.</p>
            </div>
          </div>
        </div>

        <div className="footer-inner">
          <div className="footer-brand-col">
            <Link href="/" className="footer-brand" aria-label="AURIVON home">
              <span className="brand-mark" aria-hidden="true"><Gem size={20} strokeWidth={1.5} /></span>
              <span className="brand-copy">
                <strong>AURIVON</strong>
                <small>JEWELLERY, MADE CLOSER</small>
              </span>
            </Link>
            <p className="footer-tagline">
              Connecting customers with verified independent jewellery houses across Nagpur. Browse by budget, compare specifications, buy eligible pieces directly, or request formal showroom quotations.
            </p>
            <div className="footer-pilot-badge">
              <MapPin size={13} aria-hidden="true" />
              <span>Nagpur Marketplace (Dharampeth, Mahal, Dighori &amp; Manewada)</span>
            </div>

            <div className="footer-contact-social">
              <div className="footer-meta-group">
                <h2 className="footer-col-title" style={{ marginBottom: 8 }}>Contact</h2>
                {supportConfig.supportEmail && (
                  <a href={`mailto:${supportConfig.supportEmail}`} className="footer-meta-link">
                    <Mail size={12} aria-hidden="true" /> {supportConfig.supportEmail}
                  </a>
                )}
                {supportConfig.supportPhone && (
                  <a href={`tel:${supportConfig.supportPhone}`} className="footer-meta-link">
                    <Phone size={12} aria-hidden="true" /> {supportConfig.supportPhone}
                  </a>
                )}
                <Link href="/legal/grievance" className="footer-meta-link">
                  Grievance &amp; Support Desk
                </Link>
              </div>

              {supportConfig.socialLinks.length > 0 && (
                <div className="footer-meta-group">
                  <h2 className="footer-col-title" style={{ marginBottom: 8 }}>Social</h2>
                  <div className="footer-social-pills">
                    {supportConfig.socialLinks.map((item) => (
                      <a
                        key={item.label}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="footer-social-pill"
                      >
                        {item.label}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="footer-links-group footer-links-group--4">
            {FOOTER_NAVIGATION_COLUMNS.map((col) => (
              <div key={col.id} className="footer-col">
                <h2 className="footer-col-title">{col.title}</h2>
                {col.links.map((item) => (
                  <Link key={item.href + item.label} href={item.href}>
                    {item.label}
                  </Link>
                ))}
                {col.id === "information" && (
                  <button
                    type="button"
                    className="footer-link-btn"
                    onClick={() => openCookiePreferences()}
                  >
                    Cookie Preferences
                  </button>
                )}
                {col.id === "about" && (
                  <Link href="/admin/login" style={{ color: "#b8b0a3", fontSize: 11.5, marginTop: 4 }}>
                    Platform Governance Login
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="footer-disclaimer">
          <p>
            <strong>AURIVON Marketplace Transparency Notice:</strong> Eligible artificial and non-gold pieces support Direct Buy checkout while fine gold and bespoke commissions follow itemized showroom quotations. Physical assay, BIS HUID hallmarking, and invoices are provided directly by the fulfilling showroom. Live online gateway capture and external courier dispatch require active production provider configuration.
          </p>
        </div>

        <div className="footer-bottom">
          <span>&copy; {new Date().getFullYear()} AURIVON Marketplace Technologies Pvt. Ltd. All rights reserved.</span>
          <div className="footer-legal-links">
            <Link href="/help">Help Centre</Link>
            <span aria-hidden="true">·</span>
            <Link href="/legal/about">About</Link>
            <span aria-hidden="true">·</span>
            <Link href="/legal/terms">Terms &amp; Conditions</Link>
            <span aria-hidden="true">·</span>
            <Link href="/legal/privacy">Privacy Policy</Link>
            <span aria-hidden="true">·</span>
            <Link href="/legal/policies">Policies</Link>
            <span aria-hidden="true">·</span>
            <Link href="/legal/grievance">Grievance Desk</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
