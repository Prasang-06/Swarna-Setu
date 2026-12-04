// =============================================================================
// AURIVON — MODULE 09 + 09B: CUSTOMER CHECKOUT PAGE
// Supports Direct Buy (Single Item & Multi-Vendor Cart) + Quotation Checkout
// =============================================================================

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireCustomerSession } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { PLACEHOLDER_JEWELLERY_IMAGE } from "@/lib/catalogue/formatters";
import {
  normalizeFulfilmentOption,
  normalizePurchaseMode,
  resolveProductPurchasePolicy,
} from "@/lib/catalogue/purchasing";
import { listCustomerAddresses } from "@/lib/fulfilment/address-service";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import { extractPublicPriceSummary } from "@/lib/pricing/recalculation-service";
import type { CheckoutBranchOption, CheckoutProductItemDTO } from "@/lib/orders/types";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";
import { getPaymentGatewayPosture } from "@/lib/payments/config";
import { CheckoutView } from "./checkout-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildNoIndexMetadata({
  title: "Checkout",
  description: "Complete your AURIVON order securely with showroom collection or home delivery.",
  canonicalPath: "/checkout",
});

interface CheckoutPageProps {
  searchParams: Promise<{
    productId?: string;
    quotationId?: string;
    qty?: string;
    mode?: string;
    opt?: string;
  }>;
}

export default async function CheckoutPage({ searchParams }: CheckoutPageProps) {
  const params = await searchParams;
  const qs = new URLSearchParams();
  if (params.productId) qs.set("productId", params.productId);
  if (params.quotationId) qs.set("quotationId", params.quotationId);
  if (params.qty) qs.set("qty", params.qty);
  if (params.mode) qs.set("mode", params.mode);
  if (params.opt) qs.set("opt", params.opt);
  const returnPath = qs.toString() ? `/checkout?${qs.toString()}` : "/checkout";

  const session = await requireCustomerSession(returnPath);
  const isCartMode = params.mode === "cart";

  if (!params.productId && !params.quotationId && !isCartMode) {
    redirect("/search");
  }

  const paymentPosture = getPaymentGatewayPosture();
  const paymentGatewayConfigured = paymentPosture.configured;
  const paymentCheckoutBlocked = paymentPosture.checkoutBlocked;

  const savedAddresses = await listCustomerAddresses(session.user.id);

  let productData: CheckoutProductItemDTO | null = null;
  let quotationData: {
    id: string;
    quotationNumber: string;
    shopId: string;
    shopName: string;
    title: string;
    price: number;
    currency: string;
    imageUrl: string;
    breakdown: Record<string, unknown>;
  } | null = null;
  let branches: CheckoutBranchOption[] = [];

  if (params.productId) {
    const product = await db.product.findUnique({
      where: { id: params.productId },
      include: {
        shop: {
          include: {
            deliverySettings: { select: { isEnabled: true, rateType: true } },
            branches: {
              where: { status: "active" },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
              select: { id: true, name: true, address: true, locality: true, isPrimary: true },
            },
          },
        },
        priceSnapshots: {
          where: { isCurrent: true },
          take: 1,
        },
        pricingProfile: true,
        inventoryItems: {
          select: { quantityOnHand: true, quantityReserved: true },
        },
        images: {
          orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
          take: 1,
        },
        category: { select: { id: true, name: true, slug: true } },
      },
    });

    if (!product || (product.status !== "published" && product.status !== "active")) {
      notFound();
    }

    const pricingSummary = extractPublicPriceSummary({
      priceSnapshots: product.priceSnapshots,
      pricingProfile: product.pricingProfile,
    });

    const shopDeliveryConfigured = Boolean(
      product.shop.deliveryEnabled &&
        product.shop.deliverySettings?.isEnabled &&
        product.shop.deliverySettings.rateType !== "unconfigured" &&
        product.shop.deliverySettings.rateType !== "pending_quotation"
    );

    const rawMeta = (product.metadata as Record<string, unknown> | null) ?? {};
    const policy = resolveProductPurchasePolicy({
      id: product.id,
      shopId: product.shopId,
      categoryId: product.categoryId,
      title: product.title,
      slug: product.slug,
      description: product.description,
      sku: product.sku,
      grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
      netWeight: product.netWeight ? Number(product.netWeight) : null,
      status: product.status,
      availabilityStatus: product.availabilityStatus,
      stockMode: product.stockMode,
      trackInventory: product.trackInventory,
      fulfilmentOptions: normalizeFulfilmentOption(product.fulfilmentOptions),
      deliveryLeadDays: product.deliveryLeadDays ?? null,
      purchaseMode: normalizePurchaseMode(rawMeta.purchaseMode),
      hasInventoryRecord: product.inventoryItems.length > 0,
      inStock: product.inventoryItems.some((inv) => inv.quantityOnHand - inv.quantityReserved > 0),
      attributes: (product.attributes as Record<string, unknown>) ?? {},
      pricing: {},
      metadata: {},
      pricingSummary,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
      category: product.category,
      shop: {
        id: product.shop.id,
        slug: product.shop.slug,
        displayName: product.shop.displayName,
        verificationStatus: product.shop.verificationStatus,
        deliveryEnabled: shopDeliveryConfigured,
      },
    });

    const attrs = (product.attributes as Record<string, unknown> | null) ?? {};
    branches = product.shop.branches;

    const shopOpenForOrders =
      product.shop.verificationStatus === "verified" && product.shop.sellingStatus === "active";

    productData = {
      id: product.id,
      title: product.title,
      slug: product.slug,
      shopId: product.shopId,
      shopName: product.shop.displayName,
      sku: product.sku,
      metalType:
        product.pricingProfile?.metalType ||
        (typeof attrs.metal_type === "string" ? attrs.metal_type : null) ||
        (typeof attrs.metalType === "string" ? attrs.metalType : null) ||
        "jewellery",
      purityCode:
        product.pricingProfile?.purityCode ||
        (typeof attrs.purity === "string" ? attrs.purity : null),
      netWeight: product.netWeight ? Number(product.netWeight) : null,
      grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
      imageUrl:
        sanitizePublicMediaUrl(product.images[0]?.storagePath, PLACEHOLDER_JEWELLERY_IMAGE) ||
        PLACEHOLDER_JEWELLERY_IMAGE,
      price: policy.unitPrice ?? 0,
      currency: policy.currency,
      supportsDelivery: policy.supportsDelivery,
      supportsCollection: policy.supportsCollection,
      deliveryBlockedReason: policy.deliveryBlockedReason,
      deliveryLeadDays: product.deliveryLeadDays ?? null,
      canDirectBuy: policy.canDirectBuy && shopOpenForOrders,
      directBuyDisabledReason: !shopOpenForOrders
        ? "This showroom is currently not accepting new orders."
        : policy.directBuyDisabledReason,
      branches,
    };
  } else if (params.quotationId) {
    const quote = await db.quotation.findFirst({
      where: {
        id: params.quotationId,
        status: "accepted",
        OR: [
          { customerId: session.user.id },
          { enquiry: { customerId: session.user.id } },
        ],
      },
      include: {
        shop: {
          include: {
            branches: {
              where: { status: "active" },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
              select: { id: true, name: true, address: true, locality: true, isPrimary: true },
            },
          },
        },
        product: {
          include: {
            images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 },
          },
        },
        customRequest: true,
        priceSnapshot: true,
      },
    });

    if (!quote || quote.convertedToOrderId) {
      notFound();
    }

    const price = Number(
      Number(quote.adjustedTotal) > 0 ? quote.adjustedTotal : quote.calculatedTotal
    );

    quotationData = {
      id: quote.id,
      quotationNumber: quote.quotationNumber,
      shopId: quote.shopId,
      shopName: quote.shop.displayName,
      title:
        quote.product?.title ||
        quote.customRequest?.designDescription ||
        "Custom Jewellery Piece",
      price,
      currency: quote.currency || "INR",
      imageUrl:
        sanitizePublicMediaUrl(
          quote.product?.images[0]?.storagePath,
          PLACEHOLDER_JEWELLERY_IMAGE
        ) || PLACEHOLDER_JEWELLERY_IMAGE,
      breakdown: (quote.priceSnapshot?.breakdownJson as Record<string, unknown>) || {},
    };

    branches = quote.shop.branches;
  }

  const initialQuantity = params.qty
    ? Math.min(10, Math.max(1, parseInt(params.qty, 10) || 1))
    : 1;

  return (
    <CheckoutView
      user={{
        id: session.user.id,
        displayName: session.profile?.displayName || "Valued Customer",
        email: session.user.email || "",
        phone: session.user.phone || "",
      }}
      productData={productData}
      quotationData={quotationData}
      branches={branches}
      savedAddresses={savedAddresses}
      initialQuantity={initialQuantity}
      initialSelectedOption={params.opt || null}
      cartMode={isCartMode}
      paymentGatewayConfigured={paymentGatewayConfigured}
      paymentCheckoutBlocked={paymentCheckoutBlocked}
      paymentBlockReason={paymentPosture.blockReason}
    />
  );
}
