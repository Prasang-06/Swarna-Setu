import "server-only";
import { db } from "@/lib/db";
import {
  CategoryBreakdownItem,
  CustomerEngagementFunnel,
  DateRange,
  InventoryHealthSummary,
  JewellerAnalyticsDTO,
  JewellerSubscriptionSummary,
  ProductPerformanceItem,
  TimeSeriesPoint,
} from "./types";
import { computeMetricWithComparison, generateDayBuckets } from "./dates";
import { getShopEntitlementUsage } from "@/lib/subscriptions/entitlements";

/**
 * Aggregates complete analytics for a specific jeweller showroom.
 * STRICT TENANT ISOLATION: Every single database query strictly filters by `shopId`.
 */
export async function getJewellerAnalytics(
  shopId: string,
  dateRange: DateRange
): Promise<JewellerAnalyticsDTO> {
  const { start, end, previousStart, previousEnd } = dateRange;

  // 1. Executive Summary & KPIs (Current vs Previous)
  const [
    // Current period counts
    currentActiveProducts,
    currentPublishedProducts,
    currentEnquiries,
    currentQuotations,
    currentOrders,
    currentOrderItems,
    currentPayments,
    currentViews,
    currentWishlist,

    // Previous period counts
    previousActiveProducts,
    previousPublishedProducts,
    previousEnquiries,
    previousQuotations,
    previousOrders,
    previousOrderItems,
    previousPayments,
    previousViews,
    previousWishlist,
  ] = await Promise.all([
    // Current
    db.product.count({
      where: { shopId, status: "active", createdAt: { lte: end } },
    }),
    db.product.count({
      where: { shopId, status: { in: ["active", "published"] }, createdAt: { lte: end } },
    }),
    db.enquiry.count({
      where: { shopId, createdAt: { gte: start, lte: end } },
    }),
    db.quotation.count({
      where: { shopId, createdAt: { gte: start, lte: end } },
    }),
    db.order.count({
      where: { shopId, createdAt: { gte: start, lte: end } },
    }),
    db.orderItem.findMany({
      where: { shopId, createdAt: { gte: start, lte: end } },
      select: { totalPrice: true },
    }),
    db.payment.findMany({
      where: {
        shopId,
        status: { in: ["captured", "verified", "completed"] },
        createdAt: { gte: start, lte: end },
      },
      select: { amount: true },
    }),
    db.analyticsEvent.count({
      where: {
        shopId,
        eventName: { in: ["product_view", "shop_view"] },
        createdAt: { gte: start, lte: end },
      },
    }),
    db.customerWishlistItem.count({
      where: {
        product: { shopId },
        createdAt: { gte: start, lte: end },
      },
    }),

    // Previous
    db.product.count({
      where: { shopId, status: "active", createdAt: { lte: previousEnd } },
    }),
    db.product.count({
      where: { shopId, status: { in: ["active", "published"] }, createdAt: { lte: previousEnd } },
    }),
    db.enquiry.count({
      where: { shopId, createdAt: { gte: previousStart, lte: previousEnd } },
    }),
    db.quotation.count({
      where: { shopId, createdAt: { gte: previousStart, lte: previousEnd } },
    }),
    db.order.count({
      where: { shopId, createdAt: { gte: previousStart, lte: previousEnd } },
    }),
    db.orderItem.findMany({
      where: { shopId, createdAt: { gte: previousStart, lte: previousEnd } },
      select: { totalPrice: true },
    }),
    db.payment.findMany({
      where: {
        shopId,
        status: { in: ["captured", "verified", "completed"] },
        createdAt: { gte: previousStart, lte: previousEnd },
      },
      select: { amount: true },
    }),
    db.analyticsEvent.count({
      where: {
        shopId,
        eventName: { in: ["product_view", "shop_view"] },
        createdAt: { gte: previousStart, lte: previousEnd },
      },
    }),
    db.customerWishlistItem.count({
      where: {
        product: { shopId },
        createdAt: { gte: previousStart, lte: previousEnd },
      },
    }),
  ]);

  // Sum revenues (Gross Order Value and Collected Payments)
  const currentGov = currentOrderItems.reduce((acc, item) => acc + Number(item.totalPrice), 0);
  const previousGov = previousOrderItems.reduce((acc, item) => acc + Number(item.totalPrice), 0);

  const currentCollections = currentPayments.reduce((acc, p) => acc + Number(p.amount), 0);
  const previousCollections = previousPayments.reduce((acc, p) => acc + Number(p.amount), 0);

  // Custom requests count
  const [currentCustom, previousCustom] = await Promise.all([
    db.enquiry.count({
      where: {
        shopId,
        customRequestId: { not: null },
        createdAt: { gte: start, lte: end },
      },
    }),
    db.enquiry.count({
      where: {
        shopId,
        customRequestId: { not: null },
        createdAt: { gte: previousStart, lte: previousEnd },
      },
    }),
  ]);

  // 2. Daily Time Series Generation
  const dayBuckets = generateDayBuckets(start, end);
  const [periodEvents, periodEnquiries, periodOrders] = await Promise.all([
    db.analyticsEvent.findMany({
      where: {
        shopId,
        eventName: { in: ["product_view", "shop_view"] },
        createdAt: { gte: start, lte: end },
      },
      select: { createdAt: true },
    }),
    db.enquiry.findMany({
      where: { shopId, createdAt: { gte: start, lte: end } },
      select: { createdAt: true },
    }),
    db.order.findMany({
      where: { shopId, createdAt: { gte: start, lte: end } },
      select: { createdAt: true, totalAmount: true },
    }),
  ]);

  const eventsMap = new Map<string, number>();
  for (const e of periodEvents) {
    const d = e.createdAt.toISOString().split("T")[0];
    eventsMap.set(d, (eventsMap.get(d) ?? 0) + 1);
  }

  const enquiriesMap = new Map<string, number>();
  for (const enq of periodEnquiries) {
    const d = enq.createdAt.toISOString().split("T")[0];
    enquiriesMap.set(d, (enquiriesMap.get(d) ?? 0) + 1);
  }

  const ordersMap = new Map<string, { count: number; total: number }>();
  for (const o of periodOrders) {
    const d = o.createdAt.toISOString().split("T")[0];
    const prev = ordersMap.get(d) ?? { count: 0, total: 0 };
    ordersMap.set(d, {
      count: prev.count + 1,
      total: prev.total + Number(o.totalAmount),
    });
  }

  const timeSeries: TimeSeriesPoint[] = dayBuckets.map(({ key, label }) => {
    const o = ordersMap.get(key) ?? { count: 0, total: 0 };
    return {
      date: key,
      label,
      views: eventsMap.get(key) ?? 0,
      enquiries: enquiriesMap.get(key) ?? 0,
      orders: o.count,
      revenue: Math.round(o.total * 100) / 100,
    };
  });

  // 3. Product Performance Analysis
  const [shopProducts, productViews, productWishlists, productOrderItems] = await Promise.all([
    db.product.findMany({
      where: { shopId },
      select: {
        id: true,
        title: true,
        slug: true,
        sku: true,
        status: true,
        category: { select: { name: true } },
        inventoryItems: { select: { quantityAvailable: true } },
      },
    }),
    db.analyticsEvent.groupBy({
      by: ["productId"],
      where: {
        shopId,
        productId: { not: null },
        eventName: "product_view",
        createdAt: { gte: start, lte: end },
      },
      _count: { id: true },
    }),
    db.customerWishlistItem.groupBy({
      by: ["productId"],
      where: {
        product: { shopId },
        createdAt: { gte: start, lte: end },
      },
      _count: { id: true },
    }),
    db.orderItem.groupBy({
      by: ["productId"],
      where: {
        shopId,
        createdAt: { gte: start, lte: end },
      },
      _count: { id: true },
      _sum: { totalPrice: true },
    }),
  ]);

  const pViewsMap = new Map(productViews.map((pv) => [pv.productId!, pv._count.id]));
  const pWishlistMap = new Map(productWishlists.map((pw) => [pw.productId, pw._count.id]));
  const pOrdersMap = new Map(
    productOrderItems.map((poi) => [
      poi.productId,
      { count: poi._count.id, revenue: Number(poi._sum.totalPrice ?? 0) },
    ])
  );

  const topProducts: ProductPerformanceItem[] = shopProducts.map((p) => {
    const ordersData = pOrdersMap.get(p.id) ?? { count: 0, revenue: 0 };
    const available = p.inventoryItems.reduce((acc, inv) => acc + inv.quantityAvailable, 0);

    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      sku: p.sku,
      categoryName: p.category?.name ?? "Uncategorized",
      status: p.status,
      views: pViewsMap.get(p.id) ?? 0,
      wishlistSaves: pWishlistMap.get(p.id) ?? 0,
      ordersCount: ordersData.count,
      revenue: Math.round(ordersData.revenue * 100) / 100,
      stockAvailable: available,
    };
  });

  // Sort top products primarily by revenue, then by views
  topProducts.sort((a, b) => {
    if (b.revenue !== a.revenue) return b.revenue - a.revenue;
    return b.views - a.views;
  });

  // 4. Category Performance Breakdown
  const categoryMap = new Map<
    string,
    { categoryId: string; categoryName: string; productCount: number; ordersCount: number; revenue: number }
  >();

  for (const item of topProducts) {
    const catName = item.categoryName;
    const existing = categoryMap.get(catName) ?? {
      categoryId: catName,
      categoryName: catName,
      productCount: 0,
      ordersCount: 0,
      revenue: 0,
    };
    existing.productCount += 1;
    existing.ordersCount += item.ordersCount;
    existing.revenue += item.revenue;
    categoryMap.set(catName, existing);
  }

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(categoryMap.values()).map((cat) => ({
    categoryId: cat.categoryId,
    categoryName: cat.categoryName,
    productCount: cat.productCount,
    ordersCount: cat.ordersCount,
    revenue: Math.round(cat.revenue * 100) / 100,
    percentageOfRevenue: currentGov > 0 ? Math.round((cat.revenue / currentGov) * 1000) / 10 : 0,
  }));

  categoryBreakdown.sort((a, b) => b.revenue - a.revenue);

  // 5. Customer Engagement & Conversion Funnel (orders/payments/quotations strictly separated)
  const [periodEnquiriesDetailed, cartAndCheckoutCounts, periodOrdersDetailed] = await Promise.all([
    db.enquiry.findMany({
      where: { shopId, createdAt: { gte: start, lte: end } },
      select: {
        id: true,
        createdAt: true,
        lastRespondedAt: true,
        status: true,
        quotations: { select: { id: true, status: true } },
      },
    }),
    db.analyticsEvent.groupBy({
      by: ["eventName"],
      where: {
        shopId,
        eventName: { in: ["add_to_cart", "begin_checkout"] },
        createdAt: { gte: start, lte: end },
      },
      _count: { id: true },
    }),
    db.order.findMany({
      where: { shopId, createdAt: { gte: start, lte: end } },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        fulfilmentType: true,
      },
    }),
  ]);

  const addToCartCount =
    cartAndCheckoutCounts.find((e) => e.eventName === "add_to_cart")?._count.id ?? 0;
  const beginCheckoutCount =
    cartAndCheckoutCounts.find((e) => e.eventName === "begin_checkout")?._count.id ?? 0;

  const ordersCreatedCount = periodOrdersDetailed.length;
  const ordersConfirmedCount = periodOrdersDetailed.filter((o) =>
    ["order_confirmed", "payment_confirmed", "processing", "ready_for_collection", "dispatched", "collected", "delivered", "completed"].includes(
      o.status
    )
  ).length;
  const completedOrdersCount = periodOrdersDetailed.filter((o) =>
    ["collected", "delivered", "completed"].includes(o.status)
  ).length;
  const collectOrdersCount = periodOrdersDetailed.filter(
    (o) => o.fulfilmentType === "in_store_collection"
  ).length;
  const deliverOrdersCount = periodOrdersDetailed.filter(
    (o) => o.fulfilmentType === "home_delivery"
  ).length;
  const verifiedPaymentsCount = currentPayments.length;

  const totalEnquiriesCount = periodEnquiriesDetailed.length;
  let respondedCount = 0;
  let totalResponseMs = 0;
  let responseCountWithTime = 0;
  let quotationsSentCount = 0;
  let quotationsAcceptedCount = 0;

  for (const enq of periodEnquiriesDetailed) {
    if (enq.lastRespondedAt || ["responded", "quoted", "closed"].includes(enq.status)) {
      respondedCount += 1;
      if (enq.lastRespondedAt) {
        const diff = enq.lastRespondedAt.getTime() - enq.createdAt.getTime();
        if (diff > 0) {
          totalResponseMs += diff;
          responseCountWithTime += 1;
        }
      }
    }
    if (enq.quotations.length > 0) {
      quotationsSentCount += enq.quotations.length;
      quotationsAcceptedCount += enq.quotations.filter((q) => q.status === "accepted").length;
    }
  }

  const engagement: CustomerEngagementFunnel = {
    totalViews: currentViews,
    wishlistSaves: currentWishlist,
    addToCartCount,
    beginCheckoutCount,
    addToCartRatePercentage:
      currentViews > 0 ? Math.min(100, Math.round((addToCartCount / currentViews) * 1000) / 10) : 0,
    directPurchaseConversionRate:
      currentViews > 0 ? Math.min(100, Math.round((ordersCreatedCount / currentViews) * 1000) / 10) : 0,
    totalEnquiries: totalEnquiriesCount,
    respondedEnquiries: respondedCount,
    responseRatePercentage:
      totalEnquiriesCount > 0 ? Math.round((respondedCount / totalEnquiriesCount) * 1000) / 10 : 0,
    quotationsSent: quotationsSentCount,
    quotationsAccepted: quotationsAcceptedCount,
    quotationAcceptanceRate:
      quotationsSentCount > 0
        ? Math.round((quotationsAcceptedCount / quotationsSentCount) * 1000) / 10
        : 0,
    ordersCreatedCount,
    ordersConfirmedCount,
    verifiedPaymentsCount,
    completedOrdersCount,
    collectOrdersCount,
    deliverOrdersCount,
    averageResponseTimeHours:
      responseCountWithTime > 0
        ? Math.round((totalResponseMs / responseCountWithTime / (1000 * 60 * 60)) * 10) / 10
        : null,
  };

  // 6. Inventory Health Intelligence
  const inventoryRecords = await db.productInventory.findMany({
    where: { shopId },
    select: {
      quantityOnHand: true,
      quantityReserved: true,
      quantityAvailable: true,
      lowStockThreshold: true,
    },
  });

  let unitsOnHand = 0;
  let unitsReserved = 0;
  let unitsAvailable = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const inv of inventoryRecords) {
    unitsOnHand += inv.quantityOnHand;
    unitsReserved += inv.quantityReserved;
    unitsAvailable += inv.quantityAvailable;

    const threshold = inv.lowStockThreshold ?? 2;
    if (inv.quantityAvailable <= 0) {
      outOfStockCount += 1;
    } else if (inv.quantityAvailable <= threshold) {
      lowStockCount += 1;
    }
  }

  const recentMovementsCount = await db.inventoryMovement.count({
    where: { shopId, createdAt: { gte: start, lte: end } },
  });

  const inventory: InventoryHealthSummary = {
    totalTrackedSkus: inventoryRecords.length,
    unitsOnHand,
    unitsReserved,
    unitsAvailable,
    lowStockItemsCount: lowStockCount,
    outOfStockItemsCount: outOfStockCount,
    recentMovementsCount,
  };

  // 7. Subscription & Entitlements Overview
  const currentSub = await db.shopSubscription.findFirst({
    where: {
      shopId,
      status: { in: ["active", "trialing", "past_due"] },
    },
    include: { plan: true },
    orderBy: { createdAt: "desc" },
  });

  const entitlements = await getShopEntitlementUsage(shopId);

  const subscription: JewellerSubscriptionSummary = {
    hasSubscription: !!currentSub,
    planName: currentSub?.plan.name ?? "Standard Marketplace",
    status: currentSub?.status ?? "none",
    billingInterval: currentSub?.plan.billingInterval ?? "monthly",
    currentPeriodEnd: currentSub?.currentPeriodEnd ? currentSub.currentPeriodEnd.toISOString() : null,
    cancelAtPeriodEnd: currentSub?.cancelAtPeriodEnd ?? false,
    listingsAllowed: entitlements.entitlements.maxActiveListings,
    listingsUsed: entitlements.usage.activeListings,
    teamMembersAllowed: entitlements.entitlements.maxStaffAccounts,
    teamMembersUsed: entitlements.usage.staffAccounts,
  };

  return {
    shopId,
    dateRange: {
      start: start.toISOString(),
      end: end.toISOString(),
      previousStart: previousStart.toISOString(),
      previousEnd: previousEnd.toISOString(),
      label: dateRange.label,
      period: dateRange.period,
    },
    metrics: {
      activeProducts: computeMetricWithComparison(currentActiveProducts, previousActiveProducts),
      publishedProducts: computeMetricWithComparison(currentPublishedProducts, previousPublishedProducts),
      totalEnquiries: computeMetricWithComparison(currentEnquiries, previousEnquiries),
      totalQuotations: computeMetricWithComparison(currentQuotations, previousQuotations),
      customRequests: computeMetricWithComparison(currentCustom, previousCustom),
      totalOrders: computeMetricWithComparison(currentOrders, previousOrders),
      grossOrderValue: computeMetricWithComparison(
        Math.round(currentGov * 100) / 100,
        Math.round(previousGov * 100) / 100
      ),
      verifiedPaymentCollections: computeMetricWithComparison(
        Math.round(currentCollections * 100) / 100,
        Math.round(previousCollections * 100) / 100
      ),
      totalViews: computeMetricWithComparison(currentViews, previousViews),
      wishlistSaves: computeMetricWithComparison(currentWishlist, previousWishlist),
    },
    timeSeries,
    topProducts,
    categoryBreakdown,
    engagement,
    inventory,
    subscription,
  };
}
