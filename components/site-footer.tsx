"use client";

import Link from "next/link";
import { Award, Gem, MapPin, ShieldCheck, Store } from "lucide-react";
import { openCookiePreferences } from "@/lib/consent/cookie-consent";

export function SiteFooter({ compact = false }: { compact?: boolean } = {}) {
  if (compact) {
    return (
      <footer className="site-footer site-footer--compact">
        <div className="container-wide">
          <div className="footer-bottom" style={{ borderTop: "none", paddingTop: 18, paddingBottom: 18 }}>
            <span>&copy; {new Date().getFullYear()} AURIVON Marketplace Technologies Pvt. Ltd.</span>
            <div className="footer-legal-links">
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
              Connecting customers with verified jewellery houses across Nagpur. Explore ready-to-buy collections, compare specifications, and request formal showroom quotations.
            </p>
            <div className="footer-pilot-badge">
              <MapPin size={13} aria-hidden="true" />
              <span>Nagpur Marketplace (Dharampeth, Mahal, Dighori &amp; Manewada)</span>
            </div>
          </div>

          <div className="footer-links-group">
            <div className="footer-col">
              <h2 className="footer-col-title">The Collection</h2>
              <Link href="/category/gold">Gold Jewellery (22K)</Link>
              <Link href="/category/diamonds">Certified Diamonds</Link>
              <Link href="/category/bridal">Bridal Trousseau</Link>
              <Link href="/category/bangles">Handcrafted Bangles</Link>
              <Link href="/category/chains">Chains &amp; Mangalsutras</Link>
              <Link href="/custom-request">Custom Design Studio</Link>
            </div>

            <div className="footer-col">
              <h2 className="footer-col-title">Showrooms &amp; Sellers</h2>
              <Link href="/search?sort=featured">Browse Verified Listings</Link>
              <Link href="/category/all">Full Verified Catalogue</Link>
              <Link href="/seller/login">Jeweller Portal Login</Link>
              <Link href="/seller/register">Register Your Showroom</Link>
            </div>

            <div className="footer-col">
              <h2 className="footer-col-title">Customer Care</h2>
              <Link href="/login">Customer Sign In</Link>
              <Link href="/register">Create Customer Account</Link>
              <Link href="/customer/account">Customer Account</Link>
              <Link href="/customer/orders">My Orders &amp; Delivery</Link>
              <Link href="/customer/bookings">My Enquiries &amp; Requests</Link>
              <Link href="/customer/wishlist">Saved Wishlist Pieces</Link>
              <Link href="/compare">Compare Specifications</Link>
            </div>

            <div className="footer-col">
              <h2 className="footer-col-title">Governance &amp; Policies</h2>
              <Link href="/legal/about">About AURIVON</Link>
              <Link href="/legal/terms">Terms &amp; Conditions</Link>
              <Link href="/legal/policies">Marketplace Policies</Link>
              <Link href="/legal/privacy">Privacy Policy &amp; Data Rights</Link>
              <Link href="/legal/grievance">Grievance Redressal Desk</Link>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => openCookiePreferences()}
              >
                Cookie Preferences
              </button>
              <Link href="/admin/login" style={{ color: "#b8b0a3", fontSize: 11.5, marginTop: 4 }}>
                Platform Governance Login
              </Link>
            </div>
          </div>
        </div>

        <div className="footer-disclaimer">
          <p>
            <strong>AURIVON Marketplace Transparency Notice:</strong> Eligible artificial and non-gold pieces support Direct Buy checkout while fine gold and bespoke commissions follow itemized showroom quotations. Live online gateway capture and external courier dispatch require active production provider configuration; all legal documents remain subject to formal counsel review prior to commercial launch.
          </p>
        </div>

        <div className="footer-bottom">
          <span>&copy; {new Date().getFullYear()} AURIVON Marketplace Technologies Pvt. Ltd. All rights reserved.</span>
          <div className="footer-legal-links">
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
