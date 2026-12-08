"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  Download,
  Eye,
  FileSpreadsheet,
  IndianRupee,
  Layers,
  MessageSquare,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  getAdminAnalyticsAction,
  exportAnalyticsCsvAction,
} from "@/actions/analytics";
import {
  AdminAnalyticsDTO,
  AnalyticsPeriod,
  ExportReportType,
} from "@/lib/analytics/types";
import { MetricCard } from "@/components/analytics/metric-card";
import { TrendLineChart } from "@/components/analytics/trend-line-chart";
import { BarChart } from "@/components/analytics/bar-chart";
import { DateRangeFilter } from "@/components/analytics/date-range-filter";

type AdminAnalyticsSubTab =
  | "overview"
  | "leaderboard"
  | "monetisation"
  | "backlog"
  | "categories";

export function AdminAnalyticsPanel() {
  const [period, setPeriod] = useState<AnalyticsPeriod>("last_30_days");
  const [customStart, setCustomStart] = useState<string | undefined>();
  const [customEnd, setCustomEnd] = useState<string | undefined>();

  const [data, setData] = useState<AdminAnalyticsDTO | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminAnalyticsSubTab>("overview");
  const [trendMetric, setTrendMetric] = useState<"gov" | "orders" | "users" | "subscriptions">("gov");
  const [leaderboardSearch, setLeaderboardSearch] = useState<string>("");

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await getAdminAnalyticsAction({
        period,
        customStart,
        customEnd,
      });

      if (!res.success) {
        setError(res.error?.message ?? "Failed to load platform analytics");
        setData(null);
      } else {
        setData(res.data);
      }
    } catch (err) {
      console.error("[AdminAnalyticsPanel] Fetch error:", err);
      setError("An unexpected error occurred while loading analytics.");
    } finally {
      setIsLoading(false);
    }
  }, [period, customStart, customEnd]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handlePeriodChange = (newPeriod: AnalyticsPeriod, start?: string, end?: string) => {
    setPeriod(newPeriod);
    setCustomStart(start);
    setCustomEnd(end);
  };

  const handleCsvExport = async (reportType: ExportReportType) => {
    setIsExporting(true);
    setExportNotice(null);
    try {
      const res = await exportAnalyticsCsvAction({
        scope: "admin",
        reportType,
        period,
        customStart,
        customEnd,
      });

      if (!res.success) {
        setExportNotice(`Export failed: ${res.error?.message}`);
        return;
      }

      const { fileName, csvContent, rowCount } = res.data;
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setExportNotice(`Downloaded ${fileName} (${rowCount} rows).`);
      setTimeout(() => setExportNotice(null), 5000);
    } catch (err) {
      console.error("[AdminAnalyticsPanel] Export error:", err);
      setExportNotice("Failed to generate CSV export file.");
    } finally {
      setIsExporting(false);
    }
  };

  const filteredLeaderboard = (data?.jewellerLeaderboard ?? []).filter((s) => {
    if (!leaderboardSearch) return true;
    const q = leaderboardSearch.toLowerCase();
    return s.displayName.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Header and Filter Controls */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-stone-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/80 px-2.5 py-0.5 text-xs font-semibold text-amber-900 border border-amber-300">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
              AURIVON Platform Intelligence
            </span>
            <span className="text-xs text-stone-400">|</span>
            <span className="text-xs text-stone-500 font-medium">Cross-Tenant Analytics</span>
          </div>
          <h2 className="mt-1 font-serif text-2xl font-bold tracking-tight text-stone-900 md:text-3xl">
            Marketplace Analytics &amp; Business Intelligence
          </h2>
          <p className="text-sm text-stone-600">
            Real-time aggregate platform metrics, GMV/GOV volume, subscription monetisation, and operational governance backlog.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <DateRangeFilter
            period={period}
            customStart={customStart}
            customEnd={customEnd}
            onPeriodChange={handlePeriodChange}
            isLoading={isLoading}
          />

          <button
            type="button"
            onClick={fetchAnalytics}
            disabled={isLoading}
            aria-label="Refresh platform analytics data"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-sm transition hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-900 flex items-center justify-between">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-amber-700 hover:text-amber-900 text-xs font-bold ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            <span className="font-semibold">Unable to load platform analytics:</span>
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-stone-200 pb-px text-sm font-medium">
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "overview"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          Marketplace Overview
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("leaderboard")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "leaderboard"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <Store className="h-4 w-4" />
          Jeweller Leaderboard
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("monetisation")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "monetisation"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <CreditCard className="h-4 w-4" />
          Subscriptions &amp; Monetisation
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("backlog")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "backlog"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <ShieldAlert className="h-4 w-4" />
          Operational Backlog
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("categories")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "categories"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <Layers className="h-4 w-4" />
          Category Insights
        </button>
      </div>

      {isLoading && !data && (
        <div className="flex h-64 items-center justify-center rounded-xl border border-stone-200 bg-white">
          <div className="flex flex-col items-center gap-3">
            <RefreshCw className="h-8 w-8 animate-spin text-amber-700" />
            <p className="text-sm font-medium text-stone-600">Aggregating platform intelligence...</p>
          </div>
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* TAB 1: MARKETPLACE OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* Executive KPI Grid */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <MetricCard
                  title="Gross Marketplace Order Value (GOV)"
                  metric={data.metrics.grossMarketplaceOrderValue}
                  isCurrency={true}
                  subtitle="Total customer order volume transacted"
                />
                <MetricCard
                  title="Verified Payment Collections"
                  metric={data.metrics.verifiedPaymentCollections}
                  isCurrency={true}
                  subtitle="Verified merchant collections"
                />
                <MetricCard
                  title="Platform Subscription Revenue"
                  metric={data.metrics.platformSubscriptionRevenue}
                  isCurrency={true}
                  subtitle="Showroom subscription billings"
                />
                <MetricCard
                  title="Verified Jeweller Showrooms"
                  metric={data.metrics.totalJewellers}
                  subtitle="Active authenticated retail jewellers"
                />
                <MetricCard
                  title="Active Catalogue Jewellery Items"
                  metric={data.metrics.totalProducts}
                  subtitle="Published items live in marketplace"
                />
                <MetricCard
                  title="Active Subscriptions"
                  metric={data.metrics.activeSubscriptions}
                  subtitle="Monetised jeweller accounts"
                />
                <MetricCard
                  title="Total Marketplace Orders"
                  metric={data.metrics.totalOrders}
                  subtitle="Showroom pickup collection orders"
                />
                <MetricCard
                  title="Total Marketplace Enquiries"
                  metric={data.metrics.totalEnquiries}
                  subtitle="Customer consultations initiated"
                />
                <MetricCard
                  title="Registered Customer & Member Accounts"
                  metric={data.metrics.totalUsers}
                  subtitle="Total verified profiles in system"
                />
              </div>

              {data.module15Operations && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-medium text-stone-500">Same-Day Orders ({data.dateRange.label})</div>
                    <div className="mt-1 text-2xl font-bold text-stone-900">{data.module15Operations.sameDayOrdersCount}</div>
                    <div className="mt-1 text-xs text-stone-500">
                      Success rate: <strong>{data.module15Operations.sameDaySuccessRatePercentage}%</strong> ({data.module15Operations.sameDayDeliveredCount} completed)
                    </div>
                  </div>
                  <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-medium text-stone-500">Low-Stock Active SKUs</div>
                    <div className="mt-1 text-2xl font-bold text-amber-700">{data.module15Operations.lowStockSkuCount}</div>
                    <div className="mt-1 text-xs text-stone-500">Tracked items at or below restock threshold</div>
                  </div>
                  <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-medium text-stone-500">Out-of-Stock Active SKUs</div>
                    <div className="mt-1 text-2xl font-bold text-rose-700">{data.module15Operations.stockoutSkuCount}</div>
                    <div className="mt-1 text-xs text-stone-500">Requires seller stock replenishment</div>
                  </div>
                  <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-medium text-stone-500">Expired Unpaid Reservations</div>
                    <div className="mt-1 text-2xl font-bold text-stone-900">{data.module15Operations.reservationExpiredCount}</div>
                    <div className="mt-1 text-xs text-stone-500">Pending auto-release in Shipments &amp; Ops</div>
                  </div>
                </div>
              )}

              {/* Growth Trends Chart */}
              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-stone-100 pb-3">
                  <div>
                    <h3 className="font-serif text-lg font-bold text-stone-900">
                      Platform Growth &amp; Transaction Trajectory
                    </h3>
                    <p className="text-xs text-stone-500">
                      Daily cross-showroom activity for {data.dateRange.label}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-stone-200 p-1 bg-stone-50">
                    <button
                      type="button"
                      onClick={() => setTrendMetric("gov")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "gov"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      GOV Volume (₹)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendMetric("orders")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "orders"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      Orders
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendMetric("users")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "users"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      New Users
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendMetric("subscriptions")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "subscriptions"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      Sub Revenue (₹)
                    </button>
                  </div>
                </div>

                <TrendLineChart
                  data={data.timeSeries.map((t) => ({
                    date: t.date,
                    label: t.label,
                    views: t.newUsers,
                    enquiries: t.newJewellers,
                    orders: t.orders,
                    revenue: trendMetric === "gov" ? t.grossOrderValue : t.subscriptionRevenue,
                  }))}
                  metricKey={trendMetric === "orders" ? "orders" : trendMetric === "users" ? "views" : "revenue"}
                  isCurrency={trendMetric === "gov" || trendMetric === "subscriptions"}
                  color={trendMetric === "gov" ? "#B38738" : trendMetric === "subscriptions" ? "#722631" : "#2563EB"}
                />
              </div>

              {/* Acquisition, Visitors & Conversion Integrity Breakdown */}
              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
                <div>
                  <h4 className="font-serif text-base font-semibold text-stone-900">
                    Traffic Acquisition &amp; Marketplace Conversion Integrity
                  </h4>
                  <p className="text-xs text-stone-500">
                    Consent-gated visitor metrics with strict separation between Quotation Requests, Unverified Orders, and Verified Payments.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-stone-100 bg-stone-50 p-3.5">
                    <div className="text-xs font-semibold text-stone-500">Visitors (New / Returning)</div>
                    <div className="mt-1 text-xl font-serif font-bold text-stone-900">
                      {data.acquisitionAndConversions.totalVisitors}
                    </div>
                    <div className="text-xs text-stone-600">
                      {data.acquisitionAndConversions.newVisitors} new · {data.acquisitionAndConversions.returningVisitors} returning · {data.acquisitionAndConversions.totalPageViews} views
                    </div>
                  </div>

                  <div className="rounded-lg border border-stone-100 bg-stone-50 p-3.5">
                    <div className="text-xs font-semibold text-stone-500">Direct Buy Funnel</div>
                    <div className="mt-1 text-xl font-serif font-bold text-stone-900">
                      {data.acquisitionAndConversions.addToCartRatePercentage}% Bag · {data.acquisitionAndConversions.checkoutCompletionRatePercentage}% Checkout
                    </div>
                    <div className="text-xs text-stone-600">
                      {data.acquisitionAndConversions.addToCartCount} bag · {data.acquisitionAndConversions.beginCheckoutCount} checkout · {data.acquisitionAndConversions.directPurchaseConversionRate}% conv
                    </div>
                  </div>

                  <div className="rounded-lg border border-stone-100 bg-stone-50 p-3.5">
                    <div className="text-xs font-semibold text-stone-500">Orders vs Verified Payments</div>
                    <div className="mt-1 text-xl font-serif font-bold text-stone-900">
                      {data.acquisitionAndConversions.ordersCreatedCount} Created / {data.acquisitionAndConversions.verifiedPaymentsCount} Paid
                    </div>
                    <div className="text-xs text-stone-600">
                      Confirmed: {data.acquisitionAndConversions.ordersConfirmedCount} · Completed: {data.acquisitionAndConversions.completedOrdersCount} (Collect {data.acquisitionAndConversions.collectOrdersCount} / Deliver {data.acquisitionAndConversions.deliverOrdersCount})
                    </div>
                  </div>

                  <div className="rounded-lg border border-stone-100 bg-stone-50 p-3.5">
                    <div className="text-xs font-semibold text-stone-500">Quotations &amp; Seller Funnel</div>
                    <div className="mt-1 text-xl font-serif font-bold text-stone-900">
                      {data.acquisitionAndConversions.quotationAcceptanceRatePercentage}% Quote Accept
                    </div>
                    <div className="text-xs text-stone-600">
                      {data.acquisitionAndConversions.quotationRequestsCount} reqs · {data.acquisitionAndConversions.sellerRegistrationsCount} sellers · {data.acquisitionAndConversions.storefrontsPublishedCount} live shops
                    </div>
                  </div>
                </div>

                {data.acquisitionAndConversions.trafficSources.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1 text-xs text-stone-700">
                    <span className="font-semibold text-stone-500">Traffic Sources:</span>
                    {data.acquisitionAndConversions.trafficSources.map((src) => (
                      <span
                        key={src.source}
                        className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 font-medium"
                      >
                        {src.source}: {src.visitors} visitors ({src.pageViews} views)
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick CSV Export Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                <div>
                  <h4 className="font-serif text-base font-semibold text-stone-800">
                    Platform Governance CSV Reports
                  </h4>
                  <p className="text-xs text-stone-500">
                    Export comprehensive datasets formatted securely against CSV injection attacks.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCsvExport("platform_summary")}
                    disabled={isExporting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    Platform Summary CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCsvExport("jeweller_leaderboard")}
                    disabled={isExporting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-blue-600" />
                    Jeweller Leaderboard CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCsvExport("subscriptions_report")}
                    disabled={isExporting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-amber-600" />
                    Subscriptions Report CSV
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: JEWELLER LEADERBOARD */}
          {activeTab === "leaderboard" && (
            <div className="space-y-5 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-stone-100 pb-4">
                <div>
                  <h3 className="font-serif text-lg font-bold text-stone-900">
                    Jeweller Performance Leaderboard
                  </h3>
                  <p className="text-xs text-stone-500">
                    Ranked by gross marketplace order volume across {data.dateRange.label}.
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    value={leaderboardSearch}
                    onChange={(e) => setLeaderboardSearch(e.target.value)}
                    placeholder="Search showroom name or slug..."
                    aria-label="Filter jeweller leaderboard"
                    className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-stone-700 focus:border-amber-500 focus:outline-none w-56"
                  />
                  <button
                    type="button"
                    onClick={() => handleCsvExport("jeweller_leaderboard")}
                    disabled={isExporting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition"
                  >
                    <Download className="h-3.5 w-3.5 text-stone-500" />
                    Export CSV
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50 text-stone-500 border-b border-stone-200 font-semibold uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-3">Showroom Name</th>
                      <th className="py-3 px-3">Verification</th>
                      <th className="py-3 px-3">Selling Status</th>
                      <th className="py-3 px-3 text-right">Active Listings</th>
                      <th className="py-3 px-3 text-right">Orders in Period</th>
                      <th className="py-3 px-3 text-right">Gross Order Value (₹)</th>
                      <th className="py-3 px-3 text-right">Collected Payments (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredLeaderboard.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-stone-400">
                          No jeweller records found matching the query.
                        </td>
                      </tr>
                    ) : (
                      filteredLeaderboard.map((shop) => (
                        <tr key={shop.id} className="hover:bg-amber-50/30 transition">
                          <td className="py-3 px-3">
                            <div className="font-semibold text-stone-900">{shop.displayName}</div>
                            <div className="text-[11px] text-stone-400 font-mono">/{shop.slug}</div>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                shop.verificationStatus === "verified"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border border-amber-200"
                              }`}
                            >
                              {shop.verificationStatus}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                shop.sellingStatus === "active"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-stone-100 text-stone-600"
                              }`}
                            >
                              {shop.sellingStatus}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-stone-700 font-semibold">
                            {shop.activeProducts}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-stone-700">
                            {shop.ordersCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-amber-900">
                            {new Intl.NumberFormat("en-IN", {
                              style: "currency",
                              currency: "INR",
                              maximumFractionDigits: 0,
                            }).format(shop.grossOrderValue)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-800">
                            {new Intl.NumberFormat("en-IN", {
                              style: "currency",
                              currency: "INR",
                              maximumFractionDigits: 0,
                            }).format(shop.collectedPayments)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: SUBSCRIPTIONS & MONETISATION */}
          {activeTab === "monetisation" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Estimated MRR
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-amber-900">
                    {new Intl.NumberFormat("en-IN", {
                      style: "currency",
                      currency: "INR",
                      maximumFractionDigits: 0,
                    }).format(data.subscriptionHealth.estimatedMrr)}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Monthly Recurring Revenue projection</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Active Subscriptions
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-emerald-700">
                    {data.subscriptionHealth.activeCount}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Currently billed jewellers</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Trialing Accounts
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-blue-700">
                    {data.subscriptionHealth.trialCount}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">In trial evaluation window</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Past Due / Attention
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-rose-700">
                    {data.subscriptionHealth.pastDueCount}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Accounts pending manual settlement</p>
                </div>
              </div>

              {/* Plans Distribution Table */}
              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <h3 className="font-serif text-lg font-bold text-stone-900">
                      Subscription Tier Distribution
                    </h3>
                    <p className="text-xs text-stone-500">
                      Breakdown of active subscriber tiers and pricing models.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCsvExport("subscriptions_report")}
                    disabled={isExporting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 transition"
                  >
                    <Download className="h-3.5 w-3.5 text-stone-500" />
                    Export CSV
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-stone-50 text-stone-500 border-b border-stone-200 font-semibold uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-3">Plan Code</th>
                        <th className="py-3 px-3">Plan Name</th>
                        <th className="py-3 px-3">Interval</th>
                        <th className="py-3 px-3 text-right">Price (₹)</th>
                        <th className="py-3 px-3 text-right">Active Subscribers</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.subscriptionHealth.plansDistribution.map((plan) => (
                        <tr key={plan.planCode} className="hover:bg-amber-50/30 transition">
                          <td className="py-3 px-3 font-mono text-stone-600">{plan.planCode}</td>
                          <td className="py-3 px-3 font-semibold text-stone-900">{plan.planName}</td>
                          <td className="py-3 px-3 capitalize text-stone-600">{plan.billingInterval}</td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-stone-900">
                            ₹{plan.price.toLocaleString("en-IN")}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-amber-900">
                            {plan.activeSubscribers}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: OPERATIONAL GOVERNANCE BACKLOG */}
          {activeTab === "backlog" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Pending KYC Applications
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-amber-800">
                    {data.operationalBacklog.pendingKycApplications}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Jewellers awaiting admin verification</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Catalogue Moderation Queue
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-amber-800">
                    {data.operationalBacklog.pendingProductModerations}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Products submitted for admin review</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Active Customer Disputes
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-rose-700">
                    {data.operationalBacklog.openDisputes}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Customer order escalation cases</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Pending Refund Requests
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-rose-700">
                    {data.operationalBacklog.pendingRefunds}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Customer payments awaiting settlement</p>
                </div>
              </div>

              <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
                <h4 className="font-serif text-base font-semibold text-stone-900">
                  Operational Health Assessment
                </h4>
                <p className="mt-1 text-xs text-stone-600">
                  Platform governance backlog items must be maintained within the standard 24-hour service level agreement (SLA) to ensure consumer trust and rapid jeweller onboarding.
                </p>
              </div>
            </div>
          )}

          {/* TAB 5: CATEGORY INSIGHTS */}
          {activeTab === "categories" && (
            <div className="space-y-6">
              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                <h3 className="font-serif text-lg font-bold text-stone-900 pb-3 border-b border-stone-100">
                  Cross-Platform Jewellery Categories
                </h3>
                <div className="pt-4">
                  <BarChart
                    title=""
                    data={data.categoryInsights.map((c) => ({
                      label: c.name,
                      value: c.orderValue,
                      percentage: c.percentageOfCatalogue,
                      secondaryValue: `${c.productCount} active listings • ${c.ordersCount} orders`,
                    }))}
                    isCurrency={true}
                    barColor="#B38738"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
