import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getPublicProductByIdAction } from "@/actions/catalogue";
import { getSessionSummaryAction } from "@/actions/auth";
import {
  getMyRecentlyViewedAction,
  getProductRecommendationsAction,
} from "@/actions/discovery";
import { getPublicShopBySlugAction } from "@/actions/shops";
import { JsonLd } from "@/components/seo/json-ld";
import type { ProductRecommendationsResult } from "@/lib/discovery/types";
import {
  buildCategoryCanonicalPath,
  buildProductCanonicalPath,
  buildShopCanonicalPath,
} from "@/lib/seo/canonical";
import {
  buildNoIndexMetadata,
  buildProductMetadata,
} from "@/lib/seo/metadata";
import {
  buildBreadcrumbListJsonLd,
  buildProductJsonLd,
} from "@/lib/seo/structured-data";
import { ProductDetailView } from "./product-detail-view";

export const dynamic = "force-dynamic";

const EMPTY_RECOMMENDATIONS: ProductRecommendationsResult = {
  similarProducts: [],
  moreFromShop: [],
  complementaryProducts: [],
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const rawId = decodeURIComponent(id || "").trim();
  if (!rawId) {
    return buildNoIndexMetadata({
      title: "Product Not Found",
      description: "The requested jewellery piece is unavailable.",
    });
  }

  const prodRes = await getPublicProductByIdAction(rawId);
  if (!prodRes.success || !prodRes.data.shop) {
    return buildNoIndexMetadata({
      title: "Product Not Found",
      description: "The requested jewellery piece is unavailable.",
    });
  }

  return buildProductMetadata(prodRes.data);
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const rawId = decodeURIComponent(id || "").trim();
  if (!rawId) {
    notFound();
  }

  const [prodRes, sessionRes] = await Promise.all([
    getPublicProductByIdAction(rawId),
    getSessionSummaryAction(),
  ]);

  if (!prodRes.success || !prodRes.data.shop) {
    notFound();
  }

  const product = prodRes.data;
  if (product.slug && product.slug !== rawId) {
    permanentRedirect(buildProductCanonicalPath(product));
  }

  const shop = product.shop!;
  const isAuthenticated = Boolean(
    sessionRes.success && sessionRes.data.authenticated
  );

  const [recRes, shopDetailRes, recentRes] = await Promise.all([
    getProductRecommendationsAction({ productId: product.id, limit: 4 }),
    getPublicShopBySlugAction(shop.slug),
    isAuthenticated
      ? getMyRecentlyViewedAction({ excludeProductId: product.id, limit: 4 })
      : Promise.resolve(null),
  ]);

  const breadcrumbItems = [
    { name: "Home", pathOrUrl: "/" },
    { name: "Collection", pathOrUrl: "/category/all" },
    ...(product.taxonomy?.path ?? []).map((crumb) => ({
      name: crumb.name,
      pathOrUrl: buildCategoryCanonicalPath(crumb.slug),
    })),
    { name: shop.displayName, pathOrUrl: buildShopCanonicalPath(shop.slug) },
    { name: product.title, pathOrUrl: buildProductCanonicalPath(product) },
  ];

  return (
    <>
      <JsonLd
        id="jsonld-product-breadcrumbs"
        data={buildBreadcrumbListJsonLd(breadcrumbItems)}
      />
      <JsonLd id="jsonld-product" data={buildProductJsonLd(product)} />
      <ProductDetailView
        product={product}
        initialRecommendations={
          recRes.success ? recRes.data : EMPTY_RECOMMENDATIONS
        }
        shopBranches={
          shopDetailRes.success ? (shopDetailRes.data.branches ?? []) : []
        }
        initialRecentlyViewed={
          recentRes && recentRes.success ? recentRes.data.items : null
        }
        initialSession={sessionRes.success ? sessionRes.data : null}
      />
    </>
  );
}
