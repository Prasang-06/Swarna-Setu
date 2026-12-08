export type AnalyticsPeriod =
  | "today"
  | "yesterday"
  | "last_7_days"
  | "last_30_days"
  | "last_90_days"
  | "this_month"
  | "previous_month"
  | "this_year"
  | "custom";

export interface DateRange {
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
  label: string;
  period: AnalyticsPeriod;
}

export interface MetricWithComparison {
  current: number;
  previous: number;
  delta: number;
  deltaPercentage: number | null;
}

export interface TimeSeriesPoint {
  date: string; // ISO date 'YYYY-MM-DD'
  label: string; // e.g. 'Nov 15'
  views: number;
  enquiries: number;
  orders: number;
  revenue: number; // in INR
}

export interface ProductPerformanceItem {
  id: string;
  title: string;
  slug: string | null;
  sku: string | null;
  categoryName: string;
  status: string;
  views: number;
  wishlistSaves: number;
  ordersCount: number;
  revenue: number;
  stockAvailable: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  productCount: number;
  ordersCount: number;
  revenue: number;
  percentageOfRevenue: number;
}

export interface CustomerEngagementFunnel {
  totalViews: number;
  wishlistSaves: number;
  addToCartCount: number;
  beginCheckoutCount: number;
  addToCartRatePercentage: number;
  directPurchaseConversionRate: number;
  totalEnquiries: number;
  respondedEnquiries: number;
  responseRatePercentage: number;
  quotationsSent: number;
  quotationsAccepted: number;
  quotationAcceptanceRate: number;
  ordersCreatedCount: number;
  ordersConfirmedCount: number;
  verifiedPaymentsCount: number;
  completedOrdersCount: number;
  collectOrdersCount: number;
  deliverOrdersCount: number;
  averageResponseTimeHours: number | null;
}

export interface AdminAcquisitionConversionSummary {
  totalVisitors: number;
  newVisitors: number;
  returningVisitors: number;
  totalPageViews: number;
  productViewsCount: number;
  addToCartCount: number;
  beginCheckoutCount: number;
  addToCartRatePercentage: number;
  checkoutCompletionRatePercentage: number;
  directPurchaseConversionRate: number;
  ordersCreatedCount: number;
  ordersConfirmedCount: number;
  verifiedPaymentsCount: number;
  completedOrdersCount: number;
  collectOrdersCount: number;
  deliverOrdersCount: number;
  quotationRequestsCount: number;
  quotationAcceptedCount: number;
  quotationAcceptanceRatePercentage: number;
  sellerRegistrationsCount: number;
  sellerOnboardingCompletedCount: number;
  storefrontsPublishedCount: number;
  productsPublishedCount: number;
  trafficSources: Array<{
    source: string;
    visitors: number;
    pageViews: number;
  }>;
  deviceBreakdown: Array<{
    device: string;
    count: number;
  }>;
}

export interface InventoryHealthSummary {
  totalTrackedSkus: number;
  unitsOnHand: number;
  unitsReserved: number;
  unitsAvailable: number;
  lowStockItemsCount: number;
  outOfStockItemsCount: number;
  recentMovementsCount: number;
}

export interface JewellerSubscriptionSummary {
  hasSubscription: boolean;
  planName: string;
  status: string;
  billingInterval: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  listingsAllowed: number;
  listingsUsed: number;
  teamMembersAllowed: number;
  teamMembersUsed: number;
}

export interface JewellerAnalyticsDTO {
  shopId: string;
  dateRange: {
    start: string;
    end: string;
    previousStart: string;
    previousEnd: string;
    label: string;
    period: AnalyticsPeriod;
  };
  metrics: {
    activeProducts: MetricWithComparison;
    publishedProducts: MetricWithComparison;
    totalEnquiries: MetricWithComparison;
    totalQuotations: MetricWithComparison;
    customRequests: MetricWithComparison;
    totalOrders: MetricWithComparison;
    grossOrderValue: MetricWithComparison; // In INR
    verifiedPaymentCollections: MetricWithComparison; // In INR
    totalViews: MetricWithComparison;
    wishlistSaves: MetricWithComparison;
  };
  timeSeries: TimeSeriesPoint[];
  topProducts: ProductPerformanceItem[];
  categoryBreakdown: CategoryBreakdownItem[];
  engagement: CustomerEngagementFunnel;
  inventory: InventoryHealthSummary;
  subscription: JewellerSubscriptionSummary;
}

export interface AdminGrowthPoint {
  date: string;
  label: string;
  newUsers: number;
  newJewellers: number;
  orders: number;
  grossOrderValue: number;
  subscriptionRevenue: number;
}

export interface AdminJewellerLeaderboardItem {
  id: string;
  displayName: string;
  slug: string;
  verificationStatus: string;
  sellingStatus: string;
  activeProducts: number;
  ordersCount: number;
  grossOrderValue: number;
  collectedPayments: number;
}

export interface AdminSubscriptionHealth {
  activeCount: number;
  trialCount: number;
  pastDueCount: number;
  canceledCount: number;
  estimatedMrr: number; // In INR
  plansDistribution: Array<{
    planCode: string;
    planName: string;
    activeSubscribers: number;
    price: number;
    billingInterval: string;
    totalCollected: number;
  }>;
}

export interface AdminOperationalBacklog {
  pendingKycApplications: number;
  pendingProductModerations: number;
  openDisputes: number;
  pendingRefunds: number;
}

export interface AdminCategoryInsightItem {
  id: string;
  name: string;
  productCount: number;
  ordersCount: number;
  orderValue: number;
  percentageOfCatalogue: number;
}

export interface AdminAnalyticsDTO {
  dateRange: {
    start: string;
    end: string;
    previousStart: string;
    previousEnd: string;
    label: string;
    period: AnalyticsPeriod;
  };
  metrics: {
    totalUsers: MetricWithComparison;
    totalJewellers: MetricWithComparison;
    totalProducts: MetricWithComparison;
    grossMarketplaceOrderValue: MetricWithComparison; // In INR
    verifiedPaymentCollections: MetricWithComparison; // In INR
    platformSubscriptionRevenue: MetricWithComparison; // In INR
    activeSubscriptions: MetricWithComparison;
    totalEnquiries: MetricWithComparison;
    totalOrders: MetricWithComparison;
  };
  timeSeries: AdminGrowthPoint[];
  jewellerLeaderboard: AdminJewellerLeaderboardItem[];
  subscriptionHealth: AdminSubscriptionHealth;
  operationalBacklog: AdminOperationalBacklog;
  categoryInsights: AdminCategoryInsightItem[];
  acquisitionAndConversions: AdminAcquisitionConversionSummary;
  module15Operations?: {
    sameDayOrdersCount: number;
    sameDayDeliveredCount: number;
    sameDaySuccessRatePercentage: number;
    lowStockSkuCount: number;
    stockoutSkuCount: number;
    reservationExpiredCount: number;
  };
}

export type ExportScope = "shop" | "admin";

export type ExportReportType =
  | "products_performance"
  | "orders_summary"
  | "inventory_health"
  | "platform_summary"
  | "jeweller_leaderboard"
  | "subscriptions_report";

export interface ExportCsvInput {
  scope: ExportScope;
  reportType: ExportReportType;
  shopId?: string;
  period?: AnalyticsPeriod;
  customStart?: string;
  customEnd?: string;
}

export interface ExportCsvResult {
  fileName: string;
  csvContent: string;
  rowCount: number;
}
