export interface CollectionPresentationMeta {
  title: string;
  subtitle: string;
  seoDescription: string;
  heroImg: string;
}

export const CURATED_COLLECTION_SLUGS = ["all", "gold", "diamonds", "bridal"] as const;
export type CuratedCollectionSlug = (typeof CURATED_COLLECTION_SLUGS)[number];

export function isCuratedCollectionSlug(slug: string): slug is CuratedCollectionSlug {
  return (CURATED_COLLECTION_SLUGS as readonly string[]).includes(slug.toLowerCase());
}

export const CATEGORY_PRESENTATION_METADATA: Record<string, CollectionPresentationMeta> = {
  necklaces: {
    title: "Heritage & Modern Necklaces",
    subtitle: "From Maharashtrian Kolhapuri Saaj and chokers to delicate everyday chains.",
    seoDescription:
      "Browse verified gold, diamond, and heritage necklaces crafted by Nagpur jewellers. Compare weights and specifications and request a direct showroom quotation.",
    heroImg:
      "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=1400&q=80",
  },
  earrings: {
    title: "Earrings, Jhumkas & Studs",
    subtitle: "Handcrafted gold jhumkas, daily studs, and fine diamond drops.",
    seoDescription:
      "Explore handcrafted gold jhumkas, everyday studs, and diamond drops from verified Nagpur jewellery showrooms on AURIVON.",
    heroImg:
      "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=1400&q=80",
  },
  rings: {
    title: "Gold & Diamond Rings",
    subtitle: "Solitaire rings, couple bands, and floral motifs crafted by Nagpur showrooms.",
    seoDescription:
      "Compare gold rings, couple bands, and diamond solitaire rings from verified Nagpur showrooms and enquire directly for sizing and pricing.",
    heroImg:
      "https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=1400&q=80",
  },
  bangles: {
    title: "Bangles, Kadas & Bracelets",
    subtitle: "Traditional heirloom filigree kadas, patlya bangles, and modern cuffs.",
    seoDescription:
      "Discover traditional patlya bangles, filigree kadas, and bracelets from verified Nagpur jewellers with transparent weight specifications.",
    heroImg:
      "https://images.unsplash.com/photo-1611591437281-460bfbe1220a?auto=format&fit=crop&w=1400&q=80",
  },
  chains: {
    title: "Gold Chains",
    subtitle: "Everyday and ceremonial gold chains from verified local jewellers.",
    seoDescription:
      "Browse daily-wear and ceremonial gold chains from verified neighbourhood jewellers in Nagpur on AURIVON.",
    heroImg:
      "https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?auto=format&fit=crop&w=1400&q=80",
  },
  mangalsutras: {
    title: "Mangalsutras & Sacred Styles",
    subtitle: "Classic dual-cup Vati and modern daily-wear mangalsutra designs.",
    seoDescription:
      "Explore traditional Vati and contemporary mangalsutra designs crafted by verified Nagpur jewellery houses on AURIVON.",
    heroImg:
      "https://images.unsplash.com/photo-1611591475871-34a946dfbfa2?auto=format&fit=crop&w=1400&q=80",
  },
  pendants: {
    title: "Pendants & Medallions",
    subtitle: "Auspicious medallions, gold pendants, and minimalist everyday motifs.",
    seoDescription:
      "Discover gold pendants and religious medallions crafted by verified Nagpur showrooms. Inspect weight specs and request a quotation.",
    heroImg:
      "https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1400&q=80",
  },
  bridal: {
    title: "Bridal Jewellery Sets & Trousseaus",
    subtitle: "Heirloom bridal sets and custom wedding craft from verified ateliers.",
    seoDescription:
      "Explore heirloom bridal sets and custom wedding jewellery trousseaus crafted by verified Nagpur jewellers on AURIVON.",
    heroImg:
      "https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1400&q=80",
  },
  gold: {
    title: "22K Gold Jewellery Collection",
    subtitle: "Gold jewellery listings across trusted Nagpur showrooms.",
    seoDescription:
      "Browse verified 22K and fine gold jewellery pieces from approved Nagpur showrooms on AURIVON. Compare specs and enquire directly.",
    heroImg:
      "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=1400&q=80",
  },
  diamonds: {
    title: "Diamonds & Solitaires",
    subtitle: "Solitaire diamond rings, studs, and fine creations from verified ateliers.",
    seoDescription:
      "Discover diamond rings, earrings, and solitaire creations listed by verified Nagpur showrooms with transparent specifications.",
    heroImg:
      "https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=1400&q=80",
  },
  all: {
    title: "Complete Nagpur Jewellery Collection",
    subtitle: "Explore verified fine jewellery pieces across every active Nagpur showroom.",
    seoDescription:
      "Explore the complete catalogue of verified gold, diamond, and bridal jewellery from neighbourhood showrooms across Nagpur.",
    heroImg:
      "https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1400&q=80",
  },
};

export const DEFAULT_CATEGORY_HERO_IMAGE =
  "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=1400&q=80";

