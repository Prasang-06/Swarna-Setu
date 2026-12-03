import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicShopBySlugAction } from "@/actions/shops";
import { getPublicShopCatalogueAction } from "@/actions/discovery";
import { getSessionSummaryAction } from "@/actions/auth";
import { JsonLd } from "@/components/seo/json-ld";
import { parseDiscoverySearchParams } from "@/lib/discovery/schemas";
import {
  buildShopCanonicalPath,
  hasNonCanonicalSearchParams,
} from "@/lib/seo/canonical";
import {
  buildNoIndexMetadata,
  buildShopMetadata,
} from "@/lib/seo/metadata";
import {
  buildBreadcrumbListJsonLd,
  buildJewelryStoreJsonLd,
} from "@/lib/seo/structured-data";
import { ShopProfileView } from "./shop-profile-view";

export const dynamic = "force-dynamic";

type ShopSearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<ShopSearchParams>;
}): Promise<Metadata> {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug || "").trim();
  if (!decodedSlug) {
    return buildNoIndexMetadata({
      title: "Showroom Not Found",
      description: "The requested jewellery showroom could not be found.",
    });
  }

  const shopRes = await getPublicShopBySlugAction(decodedSlug);
  if (!shopRes.success) {
    return buildNoIndexMetadata({
      title: "Showroom Not Found",
      description: "The requested jewellery showroom could not be found.",
    });
  }

  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  return buildShopMetadata(shopRes.data, undefined, {
    hasSearchOrFilterParams: hasNonCanonicalSearchParams(resolvedSearchParams),
  });
}

export default async function ShopProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<ShopSearchParams>;
}) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug || "").trim();
  if (!decodedSlug) {
    notFound();
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const initialState = parseDiscoverySearchParams(resolvedSearchParams, {
    defaultLimit: 18,
  });

  const [shopCatRes, sessionRes] = await Promise.all([
    getPublicShopCatalogueAction(decodedSlug, initialState),
    getSessionSummaryAction(),
  ]);

  if (!shopCatRes.success) {
    notFound();
  }

  const { shop, catalogue, categoryBreakdown } = shopCatRes.data;
  initialState.shopId = shop.id;

  const breadcrumbItems = [
    { name: "Home", pathOrUrl: "/" },
    { name: "Nagpur Jewellers", pathOrUrl: "/#shops" },
    { name: shop.displayName, pathOrUrl: buildShopCanonicalPath(shop.slug) },
  ];

  return (
    <>
      <JsonLd
        id="jsonld-shop-breadcrumbs"
        data={buildBreadcrumbListJsonLd(breadcrumbItems)}
      />
      <JsonLd id="jsonld-shop" data={buildJewelryStoreJsonLd(shop)} />
      <ShopProfileView
        shop={shop}
        initialState={initialState}
        initialCatalogue={catalogue}
        categoryBreakdown={categoryBreakdown}
        initialSession={sessionRes.success ? sessionRes.data : null}
      />
    </>
  );
}
