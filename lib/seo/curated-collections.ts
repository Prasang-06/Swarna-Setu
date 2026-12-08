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
    heroImg: "/images/categories/cat-necklaces.jpg",
  },
  "heritage-necklaces": {
    title: "Heritage Necklaces",
    subtitle: "Royal kundan, meenakari, and multi-strand heirloom necklaces.",
    seoDescription:
      "Explore heritage gold and bridal necklaces curated across verified Nagpur jewellery houses.",
    heroImg: "/images/categories/cat-necklaces.jpg",
  },
  "kolhapuri-saaj": {
    title: "Kolhapuri Saaj",
    subtitle: "Authentic Maharashtrian auspicious craftsmanship from trusted ateliers.",
    seoDescription:
      "Discover traditional Kolhapuri Saaj necklaces crafted by independent jewellers on AURIVON.",
    heroImg: "/images/categories/cat-mangalsutra.jpg",
  },
  "daily-wear-necklaces": {
    title: "Daily Wear Necklaces",
    subtitle: "Light-weight chains and layered silhouettes crafted for comfort.",
    seoDescription:
      "Shop delicate daily-wear gold, silver, and fashion necklaces from verified jewellers.",
    heroImg: "/images/categories/cat-pendants.jpg",
  },
  earrings: {
    title: "Earrings, Jhumkas & Studs",
    subtitle: "Handcrafted gold jhumkas, daily studs, and fine diamond drops.",
    seoDescription:
      "Explore handcrafted gold jhumkas, everyday studs, and diamond drops from verified Nagpur jewellery showrooms on AURIVON.",
    heroImg: "/images/categories/cat-earrings.jpg",
  },
  "gold-jhumka": {
    title: "Gold Jhumkas",
    subtitle: "Traditional temple and filigree jhumkas crafted in fine gold.",
    seoDescription: "Browse handcrafted gold jhumkas from verified Nagpur jewellers.",
    heroImg: "/images/categories/cat-traditional.jpg",
  },
  "traditional-earrings": {
    title: "Traditional Earrings",
    subtitle: "Festive jhumkas, chandbalis, and classic drops.",
    seoDescription: "Explore traditional gold earrings across verified Nagpur showrooms.",
    heroImg: "/images/categories/cat-traditional.jpg",
  },
  "diamond-studs": {
    title: "Diamond Studs & Drops",
    subtitle: "Brilliant-cut studs and cluster drops for work and celebrations.",
    seoDescription: "Browse diamond studs and drop earrings from verified jewellers.",
    heroImg: "/images/categories/cat-diamonds.jpg",
  },
  "studs-and-drops": {
    title: "Studs & Drops",
    subtitle: "Everyday minimal studs and versatile drop silhouettes.",
    seoDescription: "Discover lightweight studs and drop earrings on AURIVON.",
    heroImg: "/images/categories/cat-diamonds.jpg",
  },
  rings: {
    title: "Gold & Diamond Rings",
    subtitle: "Solitaire rings, couple bands, and floral motifs crafted by Nagpur showrooms.",
    seoDescription:
      "Compare gold rings, couple bands, and diamond solitaire rings from verified Nagpur showrooms and enquire directly for sizing and pricing.",
    heroImg: "/images/categories/cat-rings.jpg",
  },
  "engagement-rings": {
    title: "Engagement & Solitaire Rings",
    subtitle: "Promise rings and luminous solitaires from verified jewellers.",
    seoDescription: "Compare diamond solitaires and engagement rings across verified showrooms.",
    heroImg: "/images/categories/cat-rings.jpg",
  },
  "solitaire-ring": {
    title: "Solitaire Rings",
    subtitle: "Classic four-prong and halo solitaire designs.",
    seoDescription: "Explore diamond solitaire rings listed by verified jewellers.",
    heroImg: "/images/categories/cat-rings.jpg",
  },
  "couple-bands": {
    title: "Couple Bands",
    subtitle: "Refined 18K gold and 950 platinum bands crafted for milestones.",
    seoDescription: "Browse matching gold and platinum couple bands from verified jewellers.",
    heroImg: "/images/categories/cat-rings.jpg",
  },
  "bands-and-couple-rings": {
    title: "Bands & Couple Rings",
    subtitle: "Minimalist everyday bands and celebration rings.",
    seoDescription: "Shop bands and couple rings across verified jewellery houses.",
    heroImg: "/images/categories/cat-rings.jpg",
  },
  bangles: {
    title: "Bangles, Kadas & Bracelets",
    subtitle: "Traditional heirloom filigree kadas, patlya bangles, and modern cuffs.",
    seoDescription:
      "Discover traditional patlya bangles, filigree kadas, and bracelets from verified Nagpur jewellers with transparent weight specifications.",
    heroImg: "/images/categories/cat-bangles.jpg",
  },
  "gold-bangle": {
    title: "Gold Bangles",
    subtitle: "22K handcrafted patlya, toda, and kundan bangles.",
    seoDescription: "Explore traditional and modern 22K gold bangles on AURIVON.",
    heroImg: "/images/categories/cat-bangles.jpg",
  },
  "traditional-bangles": {
    title: "Traditional Bangles",
    subtitle: "Carved antique kadas and ceremonial bridal bangle sets.",
    seoDescription: "Discover heritage gold bangles from verified Nagpur showrooms.",
    heroImg: "/images/categories/cat-bangles.jpg",
  },
  bracelets: {
    title: "Bracelets & Cuffs",
    subtitle: "925 silver cuffs, diamond tennis bracelets, and daily gold links.",
    seoDescription: "Shop fine bracelets and sleek cuffs across verified Nagpur jewellers.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  "fine-bracelets": {
    title: "Fine & Tennis Bracelets",
    subtitle: "Sleek diamond, gold, and sterling bracelets for everyday grace.",
    seoDescription: "Explore fine diamond and silver bracelets on AURIVON.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  "diamond-tennis-bracelet": {
    title: "Diamond Tennis Bracelets",
    subtitle: "Luminous diamond lines crafted for evening and bridal wear.",
    seoDescription: "Browse diamond tennis bracelets from verified showrooms.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  chains: {
    title: "Gold & Silver Chains",
    subtitle: "Everyday and ceremonial box, rope, and classic link chains.",
    seoDescription:
      "Browse daily-wear and ceremonial gold chains from verified neighbourhood jewellers in Nagpur on AURIVON.",
    heroImg: "/images/categories/cat-chains.jpg",
  },
  "classic-gold-chains": {
    title: "Classic Gold Chains",
    subtitle: "Everyday 22K and 18K chains with transparent weight specs.",
    seoDescription: "Discover classic gold chains across verified Nagpur jewellers.",
    heroImg: "/images/categories/cat-chains.jpg",
  },
  "gold-chain": {
    title: "Gold Chains",
    subtitle: "Timeless links crafted for durability and everyday ease.",
    seoDescription: "Browse gold chains on AURIVON.",
    heroImg: "/images/categories/cat-chains.jpg",
  },
  mangalsutras: {
    title: "Mangalsutras & Sacred Styles",
    subtitle: "Classic dual-cup Vati and modern daily-wear mangalsutra designs.",
    seoDescription:
      "Explore traditional Vati and contemporary mangalsutra designs crafted by verified Nagpur jewellery houses on AURIVON.",
    heroImg: "/images/categories/cat-mangalsutra.jpg",
  },
  "maharashtrian-mangalsutras": {
    title: "Maharashtrian Mangalsutras",
    subtitle: "Iconic Vati styles rooted in regional goldsmith artistry.",
    seoDescription: "Browse Maharashtrian mangalsutras crafted by Nagpur jewellers.",
    heroImg: "/images/categories/cat-mangalsutra.jpg",
  },
  "vati-mangalsutra": {
    title: "Vati Mangalsutras",
    subtitle: "Auspicious dual-wati mangalsutras handcrafted in 22K gold.",
    seoDescription: "Explore Vati mangalsutras across verified showrooms.",
    heroImg: "/images/categories/cat-mangalsutra.jpg",
  },
  pendants: {
    title: "Pendants & Medallions",
    subtitle: "Auspicious medallions, diamond halos, and minimalist motifs.",
    seoDescription:
      "Discover gold pendants and medallions crafted by verified Nagpur showrooms. Inspect weight specs and request a quotation.",
    heroImg: "/images/categories/cat-pendants.jpg",
  },
  "diamond-and-stone-pendants": {
    title: "Diamond & Stone Pendants",
    subtitle: "Delicate halo and solitaire pendants crafted for effortless layering.",
    seoDescription: "Browse diamond and gemstone pendants on AURIVON.",
    heroImg: "/images/categories/cat-pendants.jpg",
  },
  "diamond-pendant": {
    title: "Diamond Pendants",
    subtitle: "Minimalist diamond drops for workwear and gifting.",
    seoDescription: "Discover fine diamond pendants from verified Nagpur jewellers.",
    heroImg: "/images/categories/cat-pendants.jpg",
  },
  "nose-jewellery": {
    title: "Nose Pins & Naths",
    subtitle: "Contemporary diamond pins and traditional Maharashtrian pearl naths.",
    seoDescription: "Explore gold and pearl nose pins crafted by Nagpur jewellers.",
    heroImg: "/images/categories/cat-traditional.jpg",
  },
  anklets: {
    title: "925 Silver Anklets",
    subtitle: "Sterling payals and modern everyday silver chains.",
    seoDescription: "Shop handcrafted silver anklets from verified jewellers.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  bridal: {
    title: "Bridal Jewellery Sets & Trousseaus",
    subtitle: "Heirloom bridal sets and custom wedding craft from verified ateliers.",
    seoDescription:
      "Explore heirloom bridal sets and custom wedding jewellery trousseaus crafted by verified Nagpur jewellers on AURIVON.",
    heroImg: "/images/categories/cat-bridal.jpg",
  },
  "bridal-sets": {
    title: "Bridal Jewellery Sets",
    subtitle: "Complete bridal necklaces, chokers, and earrings from verified ateliers.",
    seoDescription: "Explore bridal jewellery sets crafted by Nagpur jewellers.",
    heroImg: "/images/categories/cat-bridal.jpg",
  },
  gold: {
    title: "22K & 18K Gold Jewellery",
    subtitle: "Fine gold jewellery listings across trusted Nagpur showrooms.",
    seoDescription:
      "Browse verified 22K and fine gold jewellery pieces from approved Nagpur showrooms on AURIVON. Compare specs and enquire directly.",
    heroImg: "/images/categories/cat-necklaces.jpg",
  },
  diamonds: {
    title: "Diamonds & Solitaires",
    subtitle: "Solitaire diamond rings, studs, and fine creations from verified ateliers.",
    seoDescription:
      "Discover diamond rings, earrings, and solitaire creations listed by verified Nagpur showrooms with transparent specifications.",
    heroImg: "/images/categories/cat-diamonds.jpg",
  },
  "silver-jewellery": {
    title: "925 Sterling Silver",
    subtitle: "Contemporary cuffs, chains, anklets, and gifting keepsakes.",
    seoDescription: "Explore 925 sterling silver pieces from verified Nagpur showrooms.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  "925-silver-jewellery": {
    title: "925 Silver Jewellery",
    subtitle: "Pure sterling silver accents eligible for seamless Direct Buy.",
    seoDescription: "Shop ready-to-buy 925 silver jewellery across Nagpur jewellers.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  "sterling-silver-collection": {
    title: "925 Sterling Silver Collection",
    subtitle: "Ready-to-ship sterling rings, bracelets, and minimal earrings.",
    seoDescription: "Browse verified sterling silver designs on AURIVON.",
    heroImg: "/images/categories/cat-silver.jpg",
  },
  "fashion-contemporary-jewellery": {
    title: "Artificial & Contemporary Fashion",
    subtitle: "Statement imitation, meenakari, and modern festive edits ready to buy.",
    seoDescription: "Explore direct-buy fashion and contemporary jewellery from Nagpur boutiques.",
    heroImg: "/images/campaigns/campaign-minimal.jpg",
  },
  "fashion-statement-piece": {
    title: "Fashion Statement Jewellery",
    subtitle: "Handpicked contemporary and festive statement silhouettes.",
    seoDescription: "Browse statement fashion jewellery ready for direct purchase.",
    heroImg: "/images/campaigns/campaign-minimal.jpg",
  },
  "contemporary-statement": {
    title: "Contemporary & Statement",
    subtitle: "Modern sculptural motifs across gold, silver, and fashion finishes.",
    seoDescription: "Discover contemporary statement jewellery on AURIVON.",
    heroImg: "/images/campaigns/campaign-minimal.jpg",
  },
  "precious-stone-jewellery": {
    title: "Gemstones, Pearls & Polki",
    subtitle: "Emeralds, rubies, pearls, and uncut jadau creations.",
    seoDescription: "Explore gemstone, pearl, and polki pieces from verified Nagpur ateliers.",
    heroImg: "/images/categories/cat-necklaces.jpg",
  },
  "gemstone-heirlooms": {
    title: "Gemstone Heirlooms",
    subtitle: "Natural coloured gemstone rings, necklaces, and drops.",
    seoDescription: "Discover gemstone heirloom jewellery on AURIVON.",
    heroImg: "/images/categories/cat-necklaces.jpg",
  },
  "emerald-and-ruby-piece": {
    title: "Emerald & Ruby Edit",
    subtitle: "Precious green emerald and crimson ruby settings in fine gold.",
    seoDescription: "Browse emerald and ruby jewellery crafted by Nagpur ateliers.",
    heroImg: "/images/categories/cat-bridal.jpg",
  },
  all: {
    title: "Complete Nagpur Jewellery Collection",
    subtitle: "Explore verified fine jewellery pieces across every active Nagpur showroom.",
    seoDescription:
      "Explore the complete catalogue of verified gold, diamond, and bridal jewellery from neighbourhood showrooms across Nagpur.",
    heroImg: "/images/campaigns/campaign-bridal-festive.jpg",
  },
};

export const DEFAULT_CATEGORY_HERO_IMAGE =
  "/images/campaigns/campaign-bridal-festive.jpg";

