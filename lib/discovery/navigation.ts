import type { DiscoveryFilterState } from "@/lib/discovery/types";
import { CATEGORY_PRESENTATION_METADATA } from "@/lib/seo/curated-collections";
import type { TaxonomyNodeDTO } from "@/lib/taxonomy/types";

export const SEARCH_INPUT_PLACEHOLDER =
  "Search rings, necklaces, earrings, jewellers and more...";

export const RECENT_SEARCHES_STORAGE_KEY = "aurivon-recent-searches-v1";
export const MAX_RECENT_SEARCHES = 6;

export interface BudgetTierDefinition {
  slug: string;
  label: string;
  shortLabel: string;
  description: string;
  minPrice?: number;
  maxPrice?: number;
  href: string;
}

export const PRICE_BUDGET_TIERS: BudgetTierDefinition[] = [
  {
    slug: "under-499",
    label: "Under ₹499",
    shortLabel: "Under ₹499",
    description: "Trendy everyday studs, oxidised rings, and fashion gifting picks",
    maxPrice: 499,
    href: "/search?maxPrice=499",
  },
  {
    slug: "under-999",
    label: "Under ₹999",
    shortLabel: "Under ₹999",
    description: "Ready-to-ship jhumkas, chokers, bracelets & fashion sets",
    maxPrice: 999,
    href: "/search?maxPrice=999",
  },
  {
    slug: "under-5000",
    label: "Under ₹5,000",
    shortLabel: "Under ₹5K",
    description: "Everyday silver accents, artificial finds, and gifting tokens",
    maxPrice: 5000,
    href: "/search?maxPrice=5000",
  },
  {
    slug: "under-10000",
    label: "Under ₹10,000",
    shortLabel: "Under ₹10K",
    description: "Light jewellery, pendants, nose pins, and daily drops",
    maxPrice: 10000,
    href: "/search?maxPrice=10000",
  },
  {
    slug: "under-25000",
    label: "Under ₹25,000",
    shortLabel: "Under ₹25K",
    description: "Office wear rings, studs, chains, and fine sterling pieces",
    maxPrice: 25000,
    href: "/search?maxPrice=25000",
  },
  {
    slug: "under-50000",
    label: "Under ₹50,000",
    shortLabel: "Under ₹50K",
    description: "Classic 22K/18K lightweight designs and gifting editions",
    maxPrice: 50000,
    href: "/search?maxPrice=50000",
  },
  {
    slug: "50000-to-100000",
    label: "₹50,000 – ₹1,00,000",
    shortLabel: "₹50K – ₹1L",
    description: "Signature bangles, mangalsutras, and diamond essentials",
    minPrice: 50000,
    maxPrice: 100000,
    href: "/search?minPrice=50000&maxPrice=100000",
  },
  {
    slug: "above-100000",
    label: "Above ₹1,00,000",
    shortLabel: "Above ₹1L",
    description: "Bridal heirloom sets, solitaires, and bespoke commissions",
    minPrice: 100000,
    href: "/search?minPrice=100000",
  },
];

export interface MaterialDiscoveryTile {
  slug: string;
  label: string;
  subtitle: string;
  href: string;
  accentTag: string;
  imageUrl: string;
}

export const MATERIAL_DISCOVERY_TILES: MaterialDiscoveryTile[] = [
  {
    slug: "fashion",
    label: "Artificial & Fashion",
    subtitle: "Ready-to-buy everyday statement pieces",
    href: "/category/fashion-contemporary-jewellery",
    accentTag: "Direct Buy",
    imageUrl: "/images/campaigns/campaign-minimal.jpg",
  },
  {
    slug: "oxidised",
    label: "Oxidised Jewellery",
    subtitle: "Bohemian jhumkas, chokers & ethnic sets",
    href: "/category/oxidised-jewellery",
    accentTag: "Oxidised",
    imageUrl: "/images/categories/cat-earrings.jpg",
  },
  {
    slug: "silver",
    label: "925 Silver",
    subtitle: "Sterling ornaments & silver-plated picks",
    href: "/category/silver-jewellery",
    accentTag: "Sterling 925",
    imageUrl: "/images/categories/cat-silver.jpg",
  },
  {
    slug: "gold",
    label: "Gold Jewellery",
    subtitle: "Secondary fine 22K & 18K heritage craft",
    href: "/category/gold",
    accentTag: "22K / 18K Gold",
    imageUrl: "/images/categories/cat-traditional.jpg",
  },
  {
    slug: "diamonds",
    label: "Diamonds",
    subtitle: "Solitaires, studs & certified sets",
    href: "/category/diamonds",
    accentTag: "Diamond",
    imageUrl: "/images/categories/cat-diamonds.jpg",
  },
  {
    slug: "gemstones",
    label: "Gemstones & Polki",
    subtitle: "Kundan, pearls & festive statement jewellery",
    href: "/category/precious-stone-jewellery",
    accentTag: "Precious Stone",
    imageUrl: "/images/categories/cat-necklaces.jpg",
  },
];

export interface OccasionDiscoveryTile {
  slug: string;
  label: string;
  eyebrow: string;
  subtitle: string;
  href: string;
  imageUrl: string;
}

export const OCCASION_DISCOVERY_TILES: OccasionDiscoveryTile[] = [
  {
    slug: "wedding",
    label: "Wedding",
    eyebrow: "Bridal Suites",
    subtitle: "Chokers, haar & ceremonial gold",
    href: "/collections/wedding",
    imageUrl: "/images/categories/cat-bridal.jpg",
  },
  {
    slug: "engagement",
    label: "Engagement",
    eyebrow: "Forever Solitaires",
    subtitle: "Diamond rings & couple bands",
    href: "/search?occasion=Engagement",
    imageUrl: "/images/categories/cat-rings.jpg",
  },
  {
    slug: "anniversary",
    label: "Anniversary",
    eyebrow: "Milestone Keepsakes",
    subtitle: "Pendants, bracelets & fine bands",
    href: "/search?occasion=Anniversary",
    imageUrl: "/images/categories/cat-pendants.jpg",
  },
  {
    slug: "everyday",
    label: "Everyday",
    eyebrow: "Daily Grace",
    subtitle: "Light chains, studs & office wear",
    href: "/collections/daily-wear",
    imageUrl: "/images/campaigns/campaign-minimal.jpg",
  },
  {
    slug: "festive",
    label: "Festive",
    eyebrow: "Muhurat & Puja",
    subtitle: "Jhumkas, kadas & heritage craft",
    href: "/collections/festive",
    imageUrl: "/images/categories/cat-earrings.jpg",
  },
  {
    slug: "gifting",
    label: "Gifting",
    eyebrow: "Thoughtful Tokens",
    subtitle: "Ready-to-buy & silver gifts",
    href: "/collections/gifting",
    imageUrl: "/images/campaigns/campaign-gifting.jpg",
  },
];

export interface CuratedCollectionDefinition {
  slug: string;
  title: string;
  eyebrow: string;
  subtitle: string;
  description: string;
  heroImage: string;
  filterPatch: Partial<DiscoveryFilterState>;
  href: string;
}

export const CURATED_COLLECTION_DEFINITIONS: CuratedCollectionDefinition[] = [
  {
    slug: "daily-wear",
    title: "Daily Wear Edit",
    eyebrow: "Everyday Essentials",
    subtitle: "Comfortable light-weight pieces across independent showrooms",
    description:
      "Lightweight rings, chains, minimal studs, and subtle mangalsutras crafted for daily comfort across verified Nagpur jewellers.",
    heroImage: "/images/campaigns/campaign-minimal.jpg",
    filterPatch: { occasion: "Daily Wear", sort: "newest" },
    href: "/collections/daily-wear",
  },
  {
    slug: "wedding",
    title: "Wedding Edit",
    eyebrow: "Bridal & Trousseau",
    subtitle: "Multi-showroom bridal suites, necklaces & auspicious heirlooms",
    description:
      "Bridal necklaces, chokers, bangles, and trousseau designs from trusted family jewellers ready for direct showroom consultation.",
    heroImage: "/images/campaigns/campaign-bridal-festive.jpg",
    filterPatch: { occasion: "Bridal", sort: "newest" },
    href: "/collections/wedding",
  },
  {
    slug: "festive",
    title: "Festive Collection",
    eyebrow: "Auspicious & Muhurat",
    subtitle: "Celebrate Gudi Padwa, Diwali & family milestones",
    description:
      "Statement jhumkas, festive bangles, harams, and ceremonial gold & silver pieces curated from participating jewellers.",
    heroImage: "/images/categories/cat-necklaces.jpg",
    filterPatch: { occasion: "Festive", sort: "newest" },
    href: "/collections/festive",
  },
  {
    slug: "modern-minimal",
    title: "Modern Minimal",
    eyebrow: "Contemporary Edit",
    subtitle: "Clean silhouettes for workwear and modern styling",
    description:
      "Sleek geometric pendants, contemporary bands, diamond studs, and stackable bracelets for effortless everyday wear.",
    heroImage: "/images/categories/cat-diamonds.jpg",
    filterPatch: { designStyle: "Minimalist Contemporary", sort: "newest" },
    href: "/collections/modern-minimal",
  },
  {
    slug: "traditional",
    title: "Traditional Designs",
    eyebrow: "Heritage Craftsmanship",
    subtitle: "Maharashtrian, temple & antique filigree artistry",
    description:
      "Honouring regional goldsmith traditions including Kolhapuri saaj, vati mangalsutras, temple motifs, and handcrafted bangles.",
    heroImage: "/images/campaigns/campaign-heritage.jpg",
    filterPatch: { designStyle: "Maharashtrian Heritage", sort: "newest" },
    href: "/collections/traditional",
  },
  {
    slug: "gifting",
    title: "Gifting Collection",
    eyebrow: "Thoughtful Keepsakes",
    subtitle: "Milestone gifts from silver tokens to fine pendants",
    description:
      "Curated jewellery gifts across budgets from verified jewellers for weddings, anniversaries, birthdays, and festive blessings.",
    heroImage: "/images/campaigns/campaign-gifting.jpg",
    filterPatch: { occasion: "Gifting", sort: "newest" },
    href: "/collections/gifting",
  },
  {
    slug: "party-wear",
    title: "Party Wear",
    eyebrow: "Statement & Evening Edit",
    subtitle: "Chandelier earrings, cocktail rings & layered chokers",
    description:
      "Eye-catching fashion and plated jewellery from Nagpur showrooms ready for cocktails, sangeet nights, and celebrations.",
    heroImage: "/images/categories/cat-earrings.jpg",
    filterPatch: { occasion: "Party Wear", sort: "newest" },
    href: "/collections/party-wear",
  },
  {
    slug: "under-50k",
    title: "Under ₹50K",
    eyebrow: "Budget-Friendly Discovery",
    subtitle: "Priced listings confirmed at or below ₹50,000",
    description:
      "Browse verified ready-to-buy and fixed/rate-linked jewellery priced at ₹50,000 or less across local Nagpur showrooms.",
    heroImage: "/images/categories/cat-earrings.jpg",
    filterPatch: { maxPrice: 50000, sort: "price-asc" },
    href: "/collections/under-50k",
  },
  {
    slug: "new-arrivals",
    title: "Newly Added",
    eyebrow: "Fresh From Showrooms",
    subtitle: "Latest verified creations published across AURIVON",
    description:
      "Discover the newest necklaces, earrings, rings, silver accents, and bridal editions uploaded by verified Nagpur showrooms.",
    heroImage: "/images/categories/cat-bangles.jpg",
    filterPatch: { sort: "newest" },
    href: "/collections/new-arrivals",
  },
];

export function getCuratedCollectionDefinition(
  slug: string
): CuratedCollectionDefinition | null {
  const clean = slug.trim().toLowerCase();
  return (
    CURATED_COLLECTION_DEFINITIONS.find((c) => c.slug === clean) ?? null
  );
}

export interface MegaMenuLink {
  label: string;
  href: string;
  taxonomySlug?: string;
  badge?: string;
}

export interface MegaMenuColumn {
  title: string;
  links: MegaMenuLink[];
}

export interface MegaMenuFeaturedCard {
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
}

export interface MegaMenuItem {
  id: string;
  label: string;
  href: string;
  isAccent?: boolean;
  columns: MegaMenuColumn[];
  featuredCard: MegaMenuFeaturedCard;
}

export const MEGA_MENU_ITEMS: MegaMenuItem[] = [
  {
    id: "all-jewellery",
    label: "All Jewellery",
    href: "/category/all",
    columns: [
      {
        title: "By Jewellery Category",
        links: [
          { label: "Rings", href: "/category/rings", taxonomySlug: "rings" },
          { label: "Earrings", href: "/category/earrings", taxonomySlug: "earrings" },
          { label: "Necklaces", href: "/category/necklaces", taxonomySlug: "necklaces" },
          { label: "Pendants", href: "/category/pendants", taxonomySlug: "pendants" },
          { label: "Bangles", href: "/category/bangles", taxonomySlug: "bangles" },
          { label: "Bracelets", href: "/category/bracelets", taxonomySlug: "bracelets" },
        ],
      },
      {
        title: "More Essentials",
        links: [
          { label: "Chains", href: "/category/chains", taxonomySlug: "chains" },
          { label: "Mangalsutras", href: "/category/mangalsutras", taxonomySlug: "mangalsutras" },
          { label: "Nose Pins", href: "/category/nose-jewellery", taxonomySlug: "nose-jewellery" },
          { label: "Anklets", href: "/category/anklets", taxonomySlug: "anklets" },
          { label: "Bridal & Jewellery Sets", href: "/category/bridal-sets", taxonomySlug: "bridal-sets" },
          { label: "Men's Jewellery", href: "/category/mens-jewellery", taxonomySlug: "mens-jewellery" },
        ],
      },
      {
        title: "Shop by Budget",
        links: PRICE_BUDGET_TIERS.map((t) => ({
          label: t.label,
          href: t.href,
        })),
      },
    ],
    featuredCard: {
      eyebrow: "Verified Marketplace",
      title: "Explore All Active Pieces",
      description:
        "Filter across categories, purity, craftsmanship, budget, and independent Nagpur jewellers.",
      ctaLabel: "Browse Full Catalogue",
      href: "/category/all",
    },
  },
  {
    id: "gold",
    label: "Gold",
    href: "/category/gold",
    columns: [
      {
        title: "Gold by Category",
        links: [
          { label: "Gold Rings", href: "/category/rings?metal=Gold", taxonomySlug: "rings" },
          { label: "Gold Earrings", href: "/category/earrings?metal=Gold", taxonomySlug: "earrings" },
          { label: "Gold Necklaces", href: "/category/necklaces?metal=Gold", taxonomySlug: "necklaces" },
          { label: "Gold Bangles", href: "/category/bangles?metal=Gold", taxonomySlug: "bangles" },
          { label: "Gold Chains", href: "/category/chains?metal=Gold", taxonomySlug: "chains" },
          { label: "Gold Mangalsutras", href: "/category/mangalsutras?metal=Gold", taxonomySlug: "mangalsutras" },
        ],
      },
      {
        title: "By Karat & Craft",
        links: [
          { label: "22K (916) Gold", href: "/search?metal=Gold&purity=22K" },
          { label: "18K (750) Fine Gold", href: "/search?metal=Gold&purity=18K" },
          { label: "24K (999) Coins & Bars", href: "/search?metal=Gold&purity=24K" },
          { label: "Maharashtrian Heritage", href: "/search?metal=Gold&style=Maharashtrian%20Heritage" },
          { label: "Temple Craft Gold", href: "/search?metal=Gold&style=Temple" },
        ],
      },
    ],
    featuredCard: {
      eyebrow: "22K & 18K Gold",
      title: "Showroom Gold Consultation",
      description:
        "Compare weight specs across jewellers and request direct itemized showroom quotations.",
      ctaLabel: "Explore Gold",
      href: "/category/gold",
    },
  },
  {
    id: "diamond",
    label: "Diamond",
    href: "/category/diamonds",
    columns: [
      {
        title: "Diamond Jewellery",
        links: [
          { label: "Diamond Rings", href: "/category/rings?stone=Natural%20Diamond", taxonomySlug: "rings" },
          { label: "Diamond Earrings", href: "/category/earrings?stone=Natural%20Diamond", taxonomySlug: "earrings" },
          { label: "Diamond Necklaces", href: "/category/necklaces?stone=Natural%20Diamond", taxonomySlug: "necklaces" },
          { label: "Diamond Pendants", href: "/category/pendants?stone=Natural%20Diamond", taxonomySlug: "pendants" },
          { label: "Diamond Bracelets", href: "/category/bracelets?stone=Natural%20Diamond", taxonomySlug: "bracelets" },
        ],
      },
      {
        title: "Stone & Style",
        links: [
          { label: "All Diamond Creations", href: "/category/diamonds" },
          { label: "Solitaire Classics", href: "/search?style=Solitaire%20Classic" },
          { label: "Lab-Grown Diamond", href: "/search?stone=Lab-Grown%20Diamond" },
          { label: "Engagement & Proposals", href: "/search?occasion=Engagement" },
        ],
      },
    ],
    featuredCard: {
      eyebrow: "Fine Diamonds",
      title: "Solitaires, Studs & Bracelets",
      description:
        "Inspect clarity, carat, and setting metadata listed by verified jewellery showrooms.",
      ctaLabel: "Shop Diamonds",
      href: "/category/diamonds",
    },
  },
  {
    id: "silver",
    label: "Silver",
    href: "/category/silver-jewellery",
    columns: [
      {
        title: "925 Sterling Silver",
        links: [
          { label: "All Silver Jewellery", href: "/category/silver-jewellery", taxonomySlug: "silver-jewellery" },
          { label: "Silver Rings", href: "/category/rings?metal=Silver" },
          { label: "Silver Earrings", href: "/category/earrings?metal=Silver" },
          { label: "Silver Chains", href: "/category/chains?metal=Silver" },
          { label: "Silver Anklets", href: "/category/anklets?metal=Silver" },
          { label: "Silver Pendants", href: "/category/pendants?metal=Silver" },
        ],
      },
      {
        title: "Finish & Occasion",
        links: [
          { label: "925 Sterling Edit", href: "/search?metal=Silver&purity=925" },
          { label: "Daily Wear Silver", href: "/search?metal=Silver&occasion=Daily%20Wear" },
          { label: "Silver Gifting Ideas", href: "/search?metal=Silver&occasion=Gifting" },
        ],
      },
    ],
    featuredCard: {
      eyebrow: "925 Sterling",
      title: "Everyday & Festive Silver",
      description:
        "Discover hallmarked sterling silver wearables and gifting keepsakes for every occasion.",
      ctaLabel: "Explore Silver",
      href: "/category/silver-jewellery",
    },
  },
  {
    id: "artificial-fashion",
    label: "Fashion",
    href: "/category/fashion-contemporary-jewellery",
    columns: [
      {
        title: "Artificial & Fashion Jewellery",
        links: [
          {
            label: "All Fashion Jewellery",
            href: "/category/fashion-contemporary-jewellery",
            taxonomySlug: "fashion-contemporary-jewellery",
          },
          { label: "Fashion Earrings", href: "/category/earrings?metal=Alloy%20%2F%20Fashion" },
          { label: "Contemporary Necklaces", href: "/category/necklaces?metal=Alloy%20%2F%20Fashion" },
          { label: "Fashion Bracelets", href: "/category/bracelets?metal=Alloy%20%2F%20Fashion" },
          { label: "Under ₹5,000 Picks", href: "/search?maxPrice=5000" },
        ],
      },
      {
        title: "Direct Buy Experience",
        links: [
          { label: "Ready-to-Buy Listings", href: "/search?avail=available" },
          { label: "Modern Minimal Edit", href: "/collections/modern-minimal" },
          { label: "Gifting Under ₹10,000", href: "/search?occasion=Gifting&maxPrice=10000" },
        ],
      },
    ],
    featuredCard: {
      eyebrow: "Direct Buy Ready",
      title: "Trend-Forward Fashion Picks",
      description:
        "Add eligible fixed-price fashion jewellery straight to your bag for Shop & Collect or Delivery.",
      ctaLabel: "Shop Fashion",
      href: "/category/fashion-contemporary-jewellery",
    },
  },
  {
    id: "gemstones",
    label: "Gemstones",
    href: "/category/precious-stone-jewellery",
    columns: [
      {
        title: "Gemstones & Other Metals",
        links: [
          {
            label: "Precious-Stone Jewellery",
            href: "/category/precious-stone-jewellery",
            taxonomySlug: "precious-stone-jewellery",
          },
          { label: "Emerald Creations", href: "/search?stone=Emerald" },
          { label: "Ruby Creations", href: "/search?stone=Ruby" },
          { label: "Natural Pearl", href: "/search?stone=Pearl" },
          { label: "Uncut Polki & Jadau", href: "/search?stone=Polki" },
          { label: "950 Platinum", href: "/search?metal=Platinum" },
        ],
      },
    ],
    featuredCard: {
      eyebrow: "Gemstone Heirlooms",
      title: "Emeralds, Rubies & Polki",
      description:
        "Browse handcrafted gemstone pieces and platinum bands across verified ateliers.",
      ctaLabel: "Explore Gemstones",
      href: "/category/precious-stone-jewellery",
    },
  },
  {
    id: "collections",
    label: "Collections",
    href: "/collections",
    columns: [
      {
        title: "By Style & Occasion",
        links: CURATED_COLLECTION_DEFINITIONS.slice(0, 4).map((c) => ({
          label: c.title,
          href: c.href,
        })),
      },
      {
        title: "Signature Edits",
        links: CURATED_COLLECTION_DEFINITIONS.slice(4).map((c) => ({
          label: c.title,
          href: c.href,
        })),
      },
    ],
    featuredCard: {
      eyebrow: "Curated Multi-Shop Edits",
      title: "Collections Across Jewellers",
      description:
        "Shop cohesive edits bridging independent Nagpur showrooms in one streamlined view.",
      ctaLabel: "All Collections",
      href: "/collections",
    },
  },
  {
    id: "discover",
    label: "Discover",
    href: "/shops",
    isAccent: true,
    columns: [
      {
        title: "Explore Showrooms & Studio",
        links: [
          { label: "Shop by Jeweller Directory", href: "/shops" },
          { label: "Custom Jewellery Studio", href: "/custom-request" },
          { label: "Compare Specifications", href: "/compare" },
          { label: "Under ₹50K Selection", href: "/collections/under-50k" },
        ],
      },
      {
        title: "Customer Guides & Help",
        links: [
          { label: "Help Centre & How It Works", href: "/help" },
          { label: "Shop & Collect vs Delivery", href: "/guides/fulfilment" },
          { label: "Seller Verification Process", href: "/guides/seller-verification" },
          { label: "Ring Size & Care Guides", href: "/guides/ring-size" },
          { label: "Jewellery Care Guide", href: "/guides/jewellery-care" },
          { label: "Frequently Asked Questions", href: "/faqs" },
        ],
      },
    ],
    featuredCard: {
      eyebrow: "Local Showroom Network",
      title: "Independent Jewellers",
      description:
        "Discover KYC-verified jewellers across Nagpur neighbourhoods and visit their digital storefronts.",
      ctaLabel: "Meet the Jewellers",
      href: "/shops",
    },
  },
];

export interface NavigationFooterColumn {
  id: string;
  title: string;
  links: Array<{ label: string; href: string }>;
}

export const FOOTER_NAVIGATION_COLUMNS: NavigationFooterColumn[] = [
  {
    id: "about",
    title: "About",
    links: [
      { label: "About AURIVON", href: "/legal/about" },
      { label: "How AURIVON Works", href: "/help" },
      { label: "Verified Jewellers", href: "/shops" },
      { label: "Seller Verification Process", href: "/guides/seller-verification" },
      { label: "Sell on AURIVON", href: "/seller/register" },
    ],
  },
  {
    id: "support",
    title: "Customer Support",
    links: [
      { label: "Help Centre", href: "/help" },
      { label: "FAQs", href: "/faqs" },
      { label: "Order Tracking", href: "/customer/orders" },
      { label: "Quotation Enquiries", href: "/customer/bookings" },
      { label: "Shop & Collect / Delivery", href: "/guides/fulfilment" },
      { label: "Grievance & Contact", href: "/legal/grievance" },
    ],
  },
  {
    id: "information",
    title: "Information",
    links: [
      { label: "Ring Size Guide", href: "/guides/ring-size" },
      { label: "Jewellery Care Guide", href: "/guides/jewellery-care" },
      { label: "Marketplace Policies", href: "/legal/policies" },
      { label: "Privacy Policy", href: "/legal/privacy" },
      { label: "Terms & Conditions", href: "/legal/terms" },
    ],
  },
  {
    id: "discover",
    title: "Discover",
    links: [
      { label: "All Jewellery", href: "/category/all" },
      { label: "Gold & Diamonds", href: "/category/gold" },
      { label: "Curated Collections", href: "/collections" },
      { label: "Under ₹50,000", href: "/collections/under-50k" },
      { label: "Custom Design Studio", href: "/custom-request" },
      { label: "Compare Specifications", href: "/compare" },
    ],
  },
];

export interface PublicSupportConfig {
  supportEmail: string | null;
  supportPhone: string | null;
  socialLinks: Array<{ label: string; href: string }>;
}

/**
 * Resolves only genuinely configured public contact/social channels without fabricating handles.
 */
export function resolveConfiguredPublicSupport(
  rawEnv: Record<string, string | undefined> = process.env
): PublicSupportConfig {
  const email = rawEnv.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || null;
  const phone = rawEnv.NEXT_PUBLIC_SUPPORT_PHONE?.trim() || null;

  const candidates: Array<{ label: string; url: string | undefined }> = [
    { label: "Instagram", url: rawEnv.NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL },
    { label: "Facebook", url: rawEnv.NEXT_PUBLIC_SOCIAL_FACEBOOK_URL },
    { label: "YouTube", url: rawEnv.NEXT_PUBLIC_SOCIAL_YOUTUBE_URL },
  ];

  const socialLinks: Array<{ label: string; href: string }> = [];
  for (const item of candidates) {
    const val = item.url?.trim();
    if (!val) continue;
    try {
      const parsed = new URL(val);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        socialLinks.push({ label: item.label, href: parsed.toString() });
      }
    } catch {
      // Ignore invalid URL strings cleanly
    }
  }

  return {
    supportEmail: email,
    supportPhone: phone,
    socialLinks,
  };
}

/**
 * Computes active leaf/parent product counts per taxonomy slug from a flat TaxonomyNode list
 * so navigation UI can avoid highlighting empty categories or display verified counts safely.
 */
export function buildTaxonomyCountLookup(
  nodes: TaxonomyNodeDTO[] = []
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const node of nodes) {
    if (!node.isActive) continue;
    map[node.slug.toLowerCase()] = node.productCount ?? 0;
  }
  return map;
}
