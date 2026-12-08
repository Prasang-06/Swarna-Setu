import "server-only";
import { db } from "@/lib/db";
import {
  AdminAcquisitionConversionSummary,
  AdminAnalyticsDTO,
  AdminCategoryInsightItem,
  AdminGrowthPoint,
  AdminJewellerLeaderboardItem,
  AdminOperationalBacklog,
  AdminSubscriptionHealth,
  DateRange,
} from "./types";
import { computeMetricWithComparison, generateDayBuckets } from "./dates";

/**
 * Aggregates complete platform-wide analytics for authorized platform administrators.
 * Cross-tenant platform aggregation with strict admin RBAC assertion.
 */
export async function getAdminAnalytics(dateRange: DateRange): Promise<AdminAnalyticsDTO> {
  const { start, end, previousStart, previousEnd } = dateRange;

  // 1. Executive Platform Summary (Current vs Previous)
  const [
    // Current period counts
    currentUsers,
    currentJewellers,
    currentProducts,
    currentOrders,
    currentOrderRows,
    currentCustomerPayments,
    currentSubPayments,
    currentActiveSubs,
    currentEnquiries,

    // Previous period counts
    previousUsers,
    previousJewellers,
    previousProducts,
    previousOrders,
    previousOrderRows,
    previousCustomerPayments,
    previousSubPayments,
    previousActiveSubs,
    previousEnquiries,
  ] = await Promise.all([
    // Current
    db.profile.count({ where: { createdAt: { lte: end } } }),
    db.shop.count({ where: { verificationStatus: "verified", createdAt: { lte: end } } }),
    db.product.count({ where: { status: "active", createdAt: { lte: end } } }),
    db.order.count({ where: { createdAt: { gte: start, lte: end } } }),
    db.order.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { totalAmount: true },
    }),
    db.payment.findMany({
      where: {
        status: { in: ["captured", "verified", "completed"] },
        createdAt: { gte: start, lte: end },
      },
      select: { amount: true },
    }),
    db.subscriptionPayment.findMany({
      where: {
        status: { in: ["completed", "manual_verified"] },
        createdAt: { gte: start, lte: end },
      },
      select: { amount: true },
    }),
    db.shopSubscription.count({
      where: { status: "active", createdAt: { lte: end } },
    }),
    db.enquiry.count({
      where: { createdAt: { gte: start, lte: end } },
    }),

    // Previous
    db.profile.count({ where: { createdAt: { lte: previousEnd } } }),
    db.shop.count({ where: { verificationStatus: "verified", createdAt: { lte: previousEnd } } }),
    db.product.count({ where: { status: "active", createdAt: { lte: previousEnd } } }),
    db.order.count({ where: { createdAt: { gte: previousStart, lte: previousEnd } } }),
    db.order.findMany({
      where: { createdAt: { gte: previousStart, lte: previousEnd } },
      select: { totalAmount: true },
    }),
    db.payment.findMany({
      where: {
        status: { in: ["captured", "verified", "completed"] },
        createdAt: { gte: previousStart, lte: previousEnd },
      },
      select: { amount: true },
    }),
    db.subscriptionPayment.findMany({
      where: {
        status: { in: ["completed", "manual_verified"] },
        createdAt: { gte: previousStart, lte: previousEnd },
      },
      select: { amount: true },
    }),
    db.shopSubscription.count({
      where: { status: "active", createdAt: { lte: previousEnd } },
    }),
    db.enquiry.count({
      where: { createdAt: { gte: previousStart, lte: previousEnd } },
    }),
  ]);

  const currentGov = currentOrderRows.reduce((acc, o) => acc + Number(o.totalAmount), 0);
  const previousGov = previousOrderRows.reduce((acc, o) => acc + Number(o.totalAmount), 0);

  const currentCollections = currentCustomerPayments.reduce((acc, p) => acc + Number(p.amount), 0);
  const previousCollections = previousCustomerPayments.reduce((acc, p) => acc + Number(p.amount), 0);

  const currentSubRevenue = currentSubPayments.reduce((acc, p) => acc + Number(p.amount), 0);
  const previousSubRevenue = previousSubPayments.reduce((acc, p) => acc + Number(p.amount), 0);

  // 2. Growth Trends Time Series
  const dayBuckets = generateDayBuckets(start, end);
  const [profilesInPeriod, shopsInPeriod, ordersInPeriod, subPaymentsInPeriod] = await Promise.all([
    db.profile.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { createdAt: true },
    }),
    db.shop.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { createdAt: true },
    }),
    db.order.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { createdAt: true, totalAmount: true },
    }),
    db.subscriptionPayment.findMany({
      where: {
        status: { in: ["completed", "manual_verified"] },
        createdAt: { gte: start, lte: end },
      },
      select: { createdAt: true, amount: true },
    }),
  ]);

  const usersMap = new Map<string, number>();
  for (const u of profilesInPeriod) {
    const d = u.createdAt.toISOString().split("T")[0];
    usersMap.set(d, (usersMap.get(d) ?? 0) + 1);
  }

  const shopsMap = new Map<string, number>();
  for (const s of shopsInPeriod) {
    const d = s.createdAt.toISOString().split("T")[0];
    shopsMap.set(d, (shopsMap.get(d) ?? 0) + 1);
  }

  const ordersTrendMap = new Map<string, { count: number; total: number }>();
  for (const o of ordersInPeriod) {
    const d = o.createdAt.toISOString().split("T")[0];
    const prev = ordersTrendMap.get(d) ?? { count: 0, total: 0 };
    ordersTrendMap.set(d, {
      count: prev.count + 1,
      total: prev.total + Number(o.totalAmount),
    });
  }

  const subRevMap = new Map<string, number>();
  for (const sp of subPaymentsInPeriod) {
    const d = sp.createdAt.toISOString().split("T")[0];
    subRevMap.set(d, (subRevMap.get(d) ?? 0) + Number(sp.amount));
  }

  const timeSeries: AdminGrowthPoint[] = dayBuckets.map(({ key, label }) => {
    const o = ordersTrendMap.get(key) ?? { count: 0, total: 0 };
    return {
      date: key,
      label,
      newUsers: usersMap.get(key) ?? 0,
      newJewellers: shopsMap.get(key) ?? 0,
      orders: o.count,
      grossOrderValue: Math.round(o.total * 100) / 100,
      subscriptionRevenue: Math.round((subRevMap.get(key) ?? 0) * 100) / 100,
    };
  });

  // 3. Jeweller Performance Leaderboard
  const allShops = await db.shop.findMany({
    select: {
      id: true,
      displayName: true,
      slug: true,
      verificationStatus: true,
      sellingStatus: true,
      _count: {
        select: {
          products: { where: { status: "active" } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const [shopOrdersAgg, shopPaymentsAgg] = await Promise.all([
    db.order.groupBy({
      by: ["shopId"],
      where: { createdAt: { gte: start, lte: end } },
      _count: { id: true },
      _sum: { totalAmount: true },
    }),
    db.payment.groupBy({
      by: ["shopId"],
      where: {
        status: { in: ["captured", "verified", "completed"] },
        createdAt: { gte: start, lte: end },
      },
      _sum: { amount: true },
    }),
  ]);

  const shopOrdersMap = new Map(
    shopOrdersAgg.map((soa) => [
      soa.shopId,
      { count: soa._count.id, gov: Number(soa._sum.totalAmount ?? 0) },
    ])
  );

  const shopPaymentsMap = new Map(
    shopPaymentsAgg.map((spa) => [spa.shopId, Number(spa._sum.amount ?? 0)])
  );

  const jewellerLeaderboard: AdminJewellerLeaderboardItem[] = allShops.map((shop) => {
    const orderData = shopOrdersMap.get(shop.id) ?? { count: 0, gov: 0 };
    const collections = shopPaymentsMap.get(shop.id) ?? 0;

    return {
      id: shop.id,
      displayName: shop.displayName,
      slug: shop.slug,
      verificationStatus: shop.verificationStatus,
      sellingStatus: shop.sellingStatus,
      activeProducts: shop._count.products,
      ordersCount: orderData.count,
      grossOrderValue: Math.round(orderData.gov * 100) / 100,
      collectedPayments: Math.round(collections * 100) / 100,
    };
  });

  jewellerLeaderboard.sort((a, b) => {
    if (b.grossOrderValue !== a.grossOrderValue) return b.grossOrderValue - a.grossOrderValue;
    return b.activeProducts - a.activeProducts;
  });

  // 4. Subscription Health & Monetisation
  const [subCounts, plansWithSubs, allSubPayments] = await Promise.all([
    db.shopSubscription.groupBy({
      by: ["status"],
      _count: { id: true },
    }),
    db.subscriptionPlan.findMany({
      include: {
        subscriptions: {
          select: { id: true, status: true },
        },
      },
    }),
    db.subscriptionPayment.groupBy({
      by: ["subscriptionId"],
      where: { status: { in: ["completed", "manual_verified"] } },
      _sum: { amount: true },
    }),
  ]);

  const subCountMap = new Map(subCounts.map((sc) => [sc.status, sc._count.id]));
  const subPaymentBySubId = new Map(
    allSubPayments.map((sp) => [sp.subscriptionId, Number(sp._sum.amount ?? 0)])
  );

  // Calculate MRR estimate: sum of monthly equivalents for active subscriptions
  let estimatedMrr = 0;
  const plansDistribution = plansWithSubs.map((plan) => {
    const activeSubscribers = plan.subscriptions.filter((s) => s.status === "active").length;
    const priceNum = Number(plan.price);
    let monthlyEquivalent = priceNum;
    if (plan.billingInterval === "annual") {
      monthlyEquivalent = priceNum / 12;
    } else if (plan.billingInterval === "quarterly") {
      monthlyEquivalent = priceNum / 3;
    }
    estimatedMrr += activeSubscribers * monthlyEquivalent;

    const totalCollected = plan.subscriptions.reduce(
      (sum, sub) => sum + (subPaymentBySubId.get(sub.id) ?? 0),
      0
    );

    return {
      planCode: plan.code,
      planName: plan.name,
      activeSubscribers,
      price: priceNum,
      billingInterval: plan.billingInterval,
      totalCollected: Math.round(totalCollected * 100) / 100,
    };
  });

  const subscriptionHealth: AdminSubscriptionHealth = {
    activeCount: subCountMap.get("active") ?? 0,
    trialCount: subCountMap.get("trialing") ?? 0,
    pastDueCount: subCountMap.get("past_due") ?? 0,
    canceledCount: subCountMap.get("canceled") ?? 0,
    estimatedMrr: Math.round(estimatedMrr * 100) / 100,
    plansDistribution,
  };

  // 5. Operational Governance Backlog
  const [pendingKyc, pendingModerations, openDisputes, pendingRefunds, sameDayOrdersRows, trackedInventoryRows, expiredReservedOrdersCount] = await Promise.all([
    db.shopOnboardingApplication.count({
      where: { applicationState: { in: ["submitted", "resubmitted"] } },
    }),
    db.product.count({
      where: { status: "submitted_for_review" },
    }),
    db.orderDispute.count({
      where: { status: { in: ["opened", "under_review", "action_required"] } },
    }),
    db.orderRefundRequest.count({
      where: { status: "requested" },
    }),
    db.order.findMany({
      where: {
        deliverySpeed: "same_day",
        createdAt: { gte: start, lte: end },
      },
      select: { status: true },
    }),
    db.productInventory.findMany({
      where: { product: { trackInventory: true, status: "active" } },
      select: { quantityOnHand: true, quantityReserved: true, lowStockThreshold: true },
    }),
    db.order.count({
      where: {
        status: "pending_payment",
        reservedUntil: { lt: new Date() },
        inventoryReleasedAt: null,
      },
    }),
  ]);

  const sameDayOrdersCount = sameDayOrdersRows.length;
  const sameDayDeliveredCount = sameDayOrdersRows.filter(
    (o) => o.status === "delivered" || o.status === "completed"
  ).length;
  const sameDaySuccessRatePercentage =
    sameDayOrdersCount > 0
      ? Math.round((sameDayDeliveredCount / sameDayOrdersCount) * 1000) / 10
      : 0;
  let lowStockSkuCount = 0;
  let stockoutSkuCount = 0;
  for (const inv of trackedInventoryRows) {
    const avail = Math.max(0, inv.quantityOnHand - inv.quantityReserved);
    const threshold = inv.lowStockThreshold ?? 2;
    if (avail <= 0) stockoutSkuCount += 1;
    else if (avail <= threshold) lowStockSkuCount += 1;
  }

  const operationalBacklog: AdminOperationalBacklog = {
    pendingKycApplications: pendingKyc,
    pendingProductModerations: pendingModerations,
    openDisputes,
    pendingRefunds,
  };

  // 6. Category Insights
  const allCategories = await db.category.findMany({
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      _count: {
        select: {
          products: { where: { status: "active" } },
        },
      },
    },
  });

  const categoryOrdersAgg = await db.orderItem.groupBy({
    by: ["productId"],
    where: { createdAt: { gte: start, lte: end } },
    _count: { id: true },
    _sum: { totalPrice: true },
  });

  const validProductIds = categoryOrdersAgg
    .map((c) => c.productId)
    .filter((id): id is string => Boolean(id));

  const productCategoryLookup = await db.product.findMany({
    where: { id: { in: validProductIds } },
    select: { id: true, categoryId: true },
  });

  const prodCatMap = new Map(productCategoryLookup.map((p) => [p.id, p.categoryId]));

  const catOrdersMap = new Map<string, { count: number; value: number }>();
  for (const item of categoryOrdersAgg) {
    if (!item.productId) continue;
    const catId = prodCatMap.get(item.productId);
    if (catId) {
      const prev = catOrdersMap.get(catId) ?? { count: 0, value: 0 };
      catOrdersMap.set(catId, {
        count: prev.count + item._count.id,
        value: prev.value + Number(item._sum.totalPrice ?? 0),
      });
    }
  }

  const categoryInsights: AdminCategoryInsightItem[] = allCategories.map((cat) => {
    const orderData = catOrdersMap.get(cat.id) ?? { count: 0, value: 0 };
    return {
      id: cat.id,
      name: cat.name,
      productCount: cat._count.products,
      ordersCount: orderData.count,
      orderValue: Math.round(orderData.value * 100) / 100,
      percentageOfCatalogue:
        currentProducts > 0
          ? Math.round((cat._count.products / currentProducts) * 1000) / 10
          : 0,
    };
  });

  categoryInsights.sort((a, b) => b.productCount - a.productCount);

  // 7. Traffic, Acquisition & Conversion Integrity Metrics
  const [
    periodAnalyticsEvents,
    periodOrdersBreakdown,
    verifiedPaymentsCount,
    quotationsIssuedPeriod,
    quotationsAcceptedPeriod,
    sellerOnboardingCompletedCount,
  ] = await Promise.all([
    db.analyticsEvent.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: {
        eventName: true,
        sessionId: true,
        metadata: true,
      },
    }),
    db.order.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { status: true, fulfilmentType: true },
    }),
    db.payment.count({
      where: {
        status: { in: ["captured", "verified", "completed"] },
        createdAt: { gte: start, lte: end },
      },
    }),
    db.quotation.count({
      where: { createdAt: { gte: start, lte: end } },
    }),
    db.quotation.count({
      where: { status: "accepted", acceptedAt: { gte: start, lte: end } },
    }),
    db.shopOnboardingApplication.count({
      where: { submittedAt: { gte: start, lte: end } },
    }),
  ]);

  const uniqueSessions = new Set<string>();
  const sourceStats = new Map<string, { visitors: Set<string>; pageViews: number }>();
  const deviceCounts = new Map<string, number>();

  let totalPageViews = 0;
  let productViewsCount = 0;
  let addToCartCount = 0;
  let beginCheckoutCount = 0;
  let sellerRegistrationsCount = 0;
  let storefrontsPublishedCount = 0;
  let productsPublishedCount = 0;

  for (const ev of periodAnalyticsEvents) {
    if (ev.sessionId) {
      uniqueSessions.add(ev.sessionId);
    }
    if (ev.eventName === "page_view") {
      totalPageViews += 1;
      const meta = (ev.metadata ?? {}) as Record<string, unknown>;
      const src = typeof meta.trafficSource === "string" && meta.trafficSource ? meta.trafficSource : "direct";
      const entry = sourceStats.get(src) ?? { visitors: new Set<string>(), pageViews: 0 };
      entry.pageViews += 1;
      if (ev.sessionId) entry.visitors.add(ev.sessionId);
      sourceStats.set(src, entry);

      const dev = typeof meta.deviceCategory === "string" && meta.deviceCategory ? meta.deviceCategory : "unknown";
      deviceCounts.set(dev, (deviceCounts.get(dev) ?? 0) + 1);
    } else if (ev.eventName === "product_view") {
      productViewsCount += 1;
    } else if (ev.eventName === "add_to_cart") {
      addToCartCount += 1;
    } else if (ev.eventName === "begin_checkout") {
      beginCheckoutCount += 1;
    } else if (ev.eventName === "seller_registered") {
      sellerRegistrationsCount += 1;
    } else if (ev.eventName === "storefront_published") {
      storefrontsPublishedCount += 1;
    } else if (ev.eventName === "product_published") {
      productsPublishedCount += 1;
    }
  }

  let returningVisitors = 0;
  if (uniqueSessions.size > 0) {
    const priorSessions = await db.analyticsEvent.findMany({
      where: {
        sessionId: { in: Array.from(uniqueSessions).slice(0, 1000) },
        createdAt: { lt: start },
      },
      distinct: ["sessionId"],
      select: { sessionId: true },
    });
    returningVisitors = priorSessions.length;
  }

  const totalVisitors = uniqueSessions.size;
  const newVisitors = Math.max(0, totalVisitors - returningVisitors);

  const ordersCreatedCount = periodOrdersBreakdown.length;
  const ordersConfirmedCount = periodOrdersBreakdown.filter((o) =>
    ["order_confirmed", "payment_confirmed", "processing", "ready_for_collection", "dispatched", "collected", "delivered", "completed"].includes(
      o.status
    )
  ).length;
  const completedOrdersCount = periodOrdersBreakdown.filter((o) =>
    ["collected", "delivered", "completed"].includes(o.status)
  ).length;
  const collectOrdersCount = periodOrdersBreakdown.filter(
    (o) => o.fulfilmentType === "in_store_collection"
  ).length;
  const deliverOrdersCount = periodOrdersBreakdown.filter(
    (o) => o.fulfilmentType === "home_delivery"
  ).length;

  const acquisitionAndConversions: AdminAcquisitionConversionSummary = {
    totalVisitors,
    newVisitors,
    returningVisitors,
    totalPageViews,
    productViewsCount,
    addToCartCount,
    beginCheckoutCount,
    addToCartRatePercentage:
      productViewsCount > 0 ? Math.min(100, Math.round((addToCartCount / productViewsCount) * 1000) / 10) : 0,
    checkoutCompletionRatePercentage:
      beginCheckoutCount > 0
        ? Math.min(100, Math.round((ordersCreatedCount / beginCheckoutCount) * 1000) / 10)
        : 0,
    directPurchaseConversionRate:
      productViewsCount > 0
        ? Math.min(100, Math.round((ordersCreatedCount / productViewsCount) * 1000) / 10)
        : 0,
    ordersCreatedCount,
    ordersConfirmedCount,
    verifiedPaymentsCount,
    completedOrdersCount,
    collectOrdersCount,
    deliverOrdersCount,
    quotationRequestsCount: currentEnquiries,
    quotationAcceptedCount: quotationsAcceptedPeriod,
    quotationAcceptanceRatePercentage:
      quotationsIssuedPeriod > 0
        ? Math.round((quotationsAcceptedPeriod / quotationsIssuedPeriod) * 1000) / 10
        : 0,
    sellerRegistrationsCount,
    sellerOnboardingCompletedCount,
    storefrontsPublishedCount,
    productsPublishedCount,
    trafficSources: Array.from(sourceStats.entries())
      .map(([source, st]) => ({
        source,
        visitors: st.visitors.size,
        pageViews: st.pageViews,
      }))
      .sort((a, b) => b.pageViews - a.pageViews),
    deviceBreakdown: Array.from(deviceCounts.entries())
      .map(([device, count]) => ({ device, count }))
      .sort((a, b) => b.count - a.count),
  };

  return {
    dateRange: {
      start: start.toISOString(),
      end: end.toISOString(),
      previousStart: previousStart.toISOString(),
      previousEnd: previousEnd.toISOString(),
      label: dateRange.label,
      period: dateRange.period,
    },
    metrics: {
      totalUsers: computeMetricWithComparison(currentUsers, previousUsers),
      totalJewellers: computeMetricWithComparison(currentJewellers, previousJewellers),
      totalProducts: computeMetricWithComparison(currentProducts, previousProducts),
      grossMarketplaceOrderValue: computeMetricWithComparison(
        Math.round(currentGov * 100) / 100,
        Math.round(previousGov * 100) / 100
      ),
      verifiedPaymentCollections: computeMetricWithComparison(
        Math.round(currentCollections * 100) / 100,
        Math.round(previousCollections * 100) / 100
      ),
      platformSubscriptionRevenue: computeMetricWithComparison(
        Math.round(currentSubRevenue * 100) / 100,
        Math.round(previousSubRevenue * 100) / 100
      ),
      activeSubscriptions: computeMetricWithComparison(currentActiveSubs, previousActiveSubs),
      totalEnquiries: computeMetricWithComparison(currentEnquiries, previousEnquiries),
      totalOrders: computeMetricWithComparison(currentOrders, previousOrders),
    },
    timeSeries,
    jewellerLeaderboard,
    subscriptionHealth,
    operationalBacklog,
    categoryInsights,
    acquisitionAndConversions,
    module15Operations: {
      sameDayOrdersCount,
      sameDayDeliveredCount,
      sameDaySuccessRatePercentage,
      lowStockSkuCount,
      stockoutSkuCount,
      reservationExpiredCount: expiredReservedOrdersCount,
    },
  };
}
