"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  BarChart3,
  CheckCircle2,
  Clock,
  Compass,
  Download,
  Eye,
  FileSpreadsheet,
  Heart,
  HelpCircle,
  IndianRupee,
  Layers,
  MessageSquare,
  Package,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  getJewellerAnalyticsAction,
  exportAnalyticsCsvAction,
} from "@/actions/analytics";
import {
  AnalyticsPeriod,
  ExportReportType,
  JewellerAnalyticsDTO,
} from "@/lib/analytics/types";
import { MetricCard } from "@/components/analytics/metric-card";
import { TrendLineChart } from "@/components/analytics/trend-line-chart";
import { BarChart } from "@/components/analytics/bar-chart";
import { DateRangeFilter } from "@/components/analytics/date-range-filter";

interface SellerAnalyticsPanelProps {
  shopId: string;
  isOwner: boolean;
}

type AnalyticsSubTab = "overview" | "products" | "engagement" | "inventory" | "subscription";

export function SellerAnalyticsPanel({ shopId, isOwner }: SellerAnalyticsPanelProps) {
  const [period, setPeriod] = useState<AnalyticsPeriod>("last_30_days");
  const [customStart, setCustomStart] = useState<string | undefined>();
  const [customEnd, setCustomEnd] = useState<string | undefined>();

  const [data, setData] = useState<JewellerAnalyticsDTO | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AnalyticsSubTab>("overview");
  const [trendMetric, setTrendMetric] = useState<"revenue" | "orders" | "views" | "enquiries">("revenue");
  const [productSearch, setProductSearch] = useState<string>("");

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await getJewellerAnalyticsAction({
        shopId,
        period,
        customStart,
        customEnd,
      });

      if (!res.success) {
        setError(res.error?.message ?? "Failed to load showroom analytics");
        setData(null);
      } else {
        setData(res.data);
      }
    } catch (err) {
      console.error("[SellerAnalyticsPanel] Fetch error:", err);
      setError("An unexpected error occurred while loading analytics.");
    } finally {
      setIsLoading(false);
    }
  }, [shopId, period, customStart, customEnd]);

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
        scope: "shop",
        shopId,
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
      console.error("[handleCsvExport] Error:", err);
      setExportNotice("Failed to generate CSV file.");
    } finally {
      setIsExporting(false);
    }
  };

  const filteredProducts = (data?.topProducts ?? []).filter((p) => {
    if (!productSearch) return true;
    const q = productSearch.toLowerCase();
    return (
      p.title.toLowerCase().includes(q) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      p.categoryName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header and Controls */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-stone-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/80 px-2.5 py-0.5 text-xs font-semibold text-amber-900 border border-amber-300">
              <TrendingUp className="h-3.5 w-3.5 text-amber-700" />
              AURIVON Intelligence
            </span>
            <span className="text-xs text-stone-400">|</span>
            <span className="text-xs text-stone-500 font-medium">
              Real Showroom Ledger &amp; Engagement
            </span>
          </div>
          <h2 className="mt-1 font-serif text-2xl font-bold tracking-tight text-stone-900 md:text-3xl">
            Business Analytics &amp; Reporting
          </h2>
          <p className="text-sm text-stone-600">
            Real-time sales, order fulfilment, enquiry conversions, inventory health, and prospective customer traffic.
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
            aria-label="Refresh analytics data"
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
            <span className="font-semibold">Unable to load showroom analytics:</span>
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
          Executive Overview
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("products")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "products"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <Package className="h-4 w-4" />
          Product Performance
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("engagement")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "engagement"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          Customer Engagement &amp; Funnel
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("inventory")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "inventory"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <Layers className="h-4 w-4" />
          Inventory Health
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("subscription")}
          className={`flex items-center gap-2 border-b-2 px-4 py-2.5 transition-colors ${
            activeTab === "subscription"
              ? "border-amber-700 text-amber-900 font-semibold"
              : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          <Compass className="h-4 w-4" />
          Subscription &amp; Entitlements
        </button>
      </div>

      {isLoading && !data && (
        <div className="flex h-64 items-center justify-center rounded-xl border border-stone-200 bg-white">
          <div className="flex flex-col items-center gap-3">
            <RefreshCw className="h-8 w-8 animate-spin text-amber-700" />
            <p className="text-sm font-medium text-stone-600">Aggregating showroom metrics...</p>
          </div>
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* TAB 1: EXECUTIVE OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* Executive KPI Grid */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <MetricCard
                  title="Gross Order Value"
                  metric={data.metrics.grossOrderValue}
                  isCurrency={true}
                  subtitle="Total order book value across period"
                />
                <MetricCard
                  title="Payment Collections"
                  metric={data.metrics.verifiedPaymentCollections}
                  isCurrency={true}
                  subtitle="Verified customer settlements"
                />
                <MetricCard
                  title="Orders Fulfilled"
                  metric={data.metrics.totalOrders}
                  subtitle="Showroom customer collection orders"
                />
                <MetricCard
                  title="Enquiries Received"
                  metric={data.metrics.totalEnquiries}
                  subtitle="Customer consultations & requests"
                />
                <MetricCard
                  title="Active Catalogue Items"
                  metric={data.metrics.activeProducts}
                  subtitle="Live jewellery pieces for sale"
                />
                <MetricCard
                  title="Quotations Shared"
                  metric={data.metrics.totalQuotations}
                  subtitle="Formal custom & catalogue quotes"
                />
                <MetricCard
                  title="Product Page Views"
                  metric={data.metrics.totalViews}
                  subtitle="Prospective discovery impressions"
                />
                <MetricCard
                  title="Customer Wishlist Saves"
                  metric={data.metrics.wishlistSaves}
                  subtitle="Items bookmarked by shoppers"
                />
              </div>

              {/* Performance Trend Chart */}
              <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-stone-100 pb-3">
                  <div>
                    <h3 className="font-serif text-lg font-bold text-stone-900">
                      Showroom Growth &amp; Engagement Trend
                    </h3>
                    <p className="text-xs text-stone-500">
                      Day-by-day activity for {data.dateRange.label}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-stone-200 p-1 bg-stone-50">
                    <button
                      type="button"
                      onClick={() => setTrendMetric("revenue")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "revenue"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      Revenue (₹)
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
                      onClick={() => setTrendMetric("enquiries")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "enquiries"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      Enquiries
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendMetric("views")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        trendMetric === "views"
                          ? "bg-white text-stone-900 shadow-sm font-semibold"
                          : "text-stone-600 hover:text-stone-900"
                      }`}
                    >
                      Views
                    </button>
                  </div>
                </div>

                <TrendLineChart
                  data={data.timeSeries}
                  metricKey={trendMetric}
                  isCurrency={trendMetric === "revenue"}
                  color={trendMetric === "revenue" ? "#B38738" : "#722631"}
                />
              </div>

              {/* Category Breakdown & Quick Actions */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <BarChart
                    title="Revenue by Category Breakdown"
                    data={data.categoryBreakdown.map((c) => ({
                      label: c.categoryName,
                      value: c.revenue,
                      percentage: c.percentageOfRevenue,
                      secondaryValue: `${c.ordersCount} orders • ${c.productCount} items`,
                    }))}
                    isCurrency={true}
                    barColor="#B38738"
                  />
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
                  <h4 className="font-serif text-base font-semibold text-stone-800">
                    Export Showroom Reports
                  </h4>
                  <p className="text-xs text-stone-500">
                    Download formula-safe, tamper-resistant CSV reports directly for internal bookkeeping or accounting.
                  </p>

                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleCsvExport("products_performance")}
                      disabled={isExporting}
                      className="w-full flex items-center justify-between rounded-lg border border-stone-200 p-3 text-xs font-medium text-stone-700 hover:border-amber-400 hover:bg-stone-50 transition"
                    >
                      <span className="flex items-center gap-2">
                        <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                        Products Performance CSV
                      </span>
                      <Download className="h-3.5 w-3.5 text-stone-400" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCsvExport("orders_summary")}
                      disabled={isExporting}
                      className="w-full flex items-center justify-between rounded-lg border border-stone-200 p-3 text-xs font-medium text-stone-700 hover:border-amber-400 hover:bg-stone-50 transition"
                    >
                      <span className="flex items-center gap-2">
                        <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                        Orders Summary CSV
                      </span>
                      <Download className="h-3.5 w-3.5 text-stone-400" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCsvExport("inventory_health")}
                      disabled={isExporting}
                      className="w-full flex items-center justify-between rounded-lg border border-stone-200 p-3 text-xs font-medium text-stone-700 hover:border-amber-400 hover:bg-stone-50 transition"
                    >
                      <span className="flex items-center gap-2">
                        <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                        Inventory Health CSV
                      </span>
                      <Download className="h-3.5 w-3.5 text-stone-400" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PRODUCT PERFORMANCE */}
          {activeTab === "products" && (
            <div className="space-y-5 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-stone-100 pb-4">
                <div>
                  <h3 className="font-serif text-lg font-bold text-stone-900">
                    Product Performance Leaderboard
                  </h3>
                  <p className="text-xs text-stone-500">
                    Track individual item popularity, page views, customer saves, and direct order revenue.
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Search title, SKU, category..."
                    aria-label="Filter products table"
                    className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-stone-700 focus:border-amber-500 focus:outline-none w-56"
                  />
                  <button
                    type="button"
                    onClick={() => handleCsvExport("products_performance")}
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
                      <th className="py-3 px-3">Product</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 text-right">Stock</th>
                      <th className="py-3 px-3 text-right">Views</th>
                      <th className="py-3 px-3 text-right">Wishlist</th>
                      <th className="py-3 px-3 text-right">Orders</th>
                      <th className="py-3 px-3 text-right">Revenue (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-stone-400">
                          No products found matching the criteria.
                        </td>
                      </tr>
                    ) : (
                      filteredProducts.map((p) => (
                        <tr key={p.id} className="hover:bg-amber-50/30 transition">
                          <td className="py-3 px-3">
                            <div className="font-semibold text-stone-800">{p.title}</div>
                            {p.sku && <div className="text-[11px] text-stone-400 font-mono">SKU: {p.sku}</div>}
                          </td>
                          <td className="py-3 px-3 text-stone-600">{p.categoryName}</td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                p.status === "active"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-stone-100 text-stone-600"
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            <span
                              className={`font-semibold ${
                                p.stockAvailable <= 0
                                  ? "text-rose-600"
                                  : p.stockAvailable <= 2
                                  ? "text-amber-600"
                                  : "text-stone-700"
                              }`}
                            >
                              {p.stockAvailable}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-stone-600">
                            {p.views}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-stone-600">
                            {p.wishlistSaves}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-stone-800">
                            {p.ordersCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-amber-900">
                            {new Intl.NumberFormat("en-IN", {
                              style: "currency",
                              currency: "INR",
                              maximumFractionDigits: 0,
                            }).format(p.revenue)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: CUSTOMER ENGAGEMENT & FUNNEL */}
          {activeTab === "engagement" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Response Rate
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-stone-900">
                    {data.engagement.responseRatePercentage}%
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {data.engagement.respondedEnquiries} of {data.engagement.totalEnquiries} enquiries answered
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Quotation Acceptance
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-stone-900">
                    {data.engagement.quotationAcceptanceRate}%
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {data.engagement.quotationsAccepted} of {data.engagement.quotationsSent} quotes accepted
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Average Response Time
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-stone-900">
                    {data.engagement.averageResponseTimeHours !== null
                      ? `${data.engagement.averageResponseTimeHours} hrs`
                      : "N/A"}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Time from enquiry receipt to initial response
                  </p>
                </div>
              </div>

              {/* Engagement Funnel Visualization */}
              <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm space-y-4">
                <h3 className="font-serif text-lg font-bold text-stone-900">
                  Customer Conversion Funnel
                </h3>
                <p className="text-xs text-stone-500">
                  Step-by-step conversion from discovery view to quotation agreement.
                </p>

                <div className="space-y-3 pt-3">
                  {[
                    { label: "1. Showroom & Product Views", count: data.engagement.totalViews, color: "#B38738" },
                    { label: "2. Customer Wishlist Saves", count: data.engagement.wishlistSaves, color: "#C49A4B" },
                    { label: "3. Added to Bag (Direct Buy Intent)", count: data.engagement.addToCartCount, color: "#9C7329" },
                    { label: "4. Checkout Initiated", count: data.engagement.beginCheckoutCount, color: "#7A581C" },
                    { label: "5. Direct Enquiries / Quotation Requests", count: data.engagement.totalEnquiries, color: "#D1AC60" },
                    { label: "6. Showroom Responses Shared", count: data.engagement.respondedEnquiries, color: "#8E3340" },
                    { label: "7. Formal Quotations Sent", count: data.engagement.quotationsSent, color: "#722631" },
                    { label: "8. Quotations Accepted by Customer", count: data.engagement.quotationsAccepted, color: "#4A1820" },
                  ].map((step, idx) => {
                    const maxCount = Math.max(data.engagement.totalViews, 1);
                    const pct = Math.min(100, Math.max(3, (step.count / maxCount) * 100));

                    return (
                      <div key={idx} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-medium text-stone-700">
                          <span>{step.label}</span>
                          <span className="font-mono font-bold text-stone-900">{step.count}</span>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, backgroundColor: step.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Order Integrity & Direct Purchase Conversion Distinction */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Add-to-Bag Rate
                  </span>
                  <div className="mt-2 text-2xl font-serif font-bold text-stone-900">
                    {data.engagement.addToCartRatePercentage}%
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {data.engagement.addToCartCount} bag adds from views
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Orders Created vs Confirmed
                  </span>
                  <div className="mt-2 text-2xl font-serif font-bold text-stone-900">
                    {data.engagement.ordersCreatedCount} / {data.engagement.ordersConfirmedCount}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Shop &amp; Collect: {data.engagement.collectOrdersCount} · Deliver: {data.engagement.deliverOrdersCount}
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Verified Payments
                  </span>
                  <div className="mt-2 text-2xl font-serif font-bold text-emerald-800">
                    {data.engagement.verifiedPaymentsCount}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Captured/verified payment records only
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Completed Fulfilment
                  </span>
                  <div className="mt-2 text-2xl font-serif font-bold text-stone-900">
                    {data.engagement.completedOrdersCount}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Direct Purchase Conv: {data.engagement.directPurchaseConversionRate}%
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: INVENTORY INTELLIGENCE */}
          {activeTab === "inventory" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Total Tracked SKUs
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-stone-900">
                    {data.inventory.totalTrackedSkus}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Catalogue items in warehouse</p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Units Available
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-emerald-700">
                    {data.inventory.unitsAvailable}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {data.inventory.unitsOnHand} on hand • {data.inventory.unitsReserved} reserved
                  </p>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5 shadow-sm">
                  <span className="text-xs font-semibold text-amber-800 uppercase tracking-wider">
                    Low Stock Alerts
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-amber-900">
                    {data.inventory.lowStockItemsCount}
                  </div>
                  <p className="mt-1 text-xs text-amber-700">Items at or below reorder threshold</p>
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-5 shadow-sm">
                  <span className="text-xs font-semibold text-rose-800 uppercase tracking-wider">
                    Out of Stock Items
                  </span>
                  <div className="mt-2 text-3xl font-serif font-bold text-rose-900">
                    {data.inventory.outOfStockItemsCount}
                  </div>
                  <p className="mt-1 text-xs text-rose-700">Depleted items requiring replenishment</p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
                <div>
                  <h4 className="font-serif text-base font-semibold text-stone-800">
                    Inventory Stock Movement Ledger
                  </h4>
                  <p className="text-xs text-stone-500">
                    {data.inventory.recentMovementsCount} movements recorded in {data.dateRange.label}.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleCsvExport("inventory_health")}
                  disabled={isExporting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-800 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Full Inventory CSV
                </button>
              </div>
            </div>
          )}

          {/* TAB 5: SUBSCRIPTION & ENTITLEMENTS */}
          {activeTab === "subscription" && (
            <div className="space-y-6">
              <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm space-y-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-stone-100 pb-4">
                  <div>
                    <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                      Current Showroom Plan
                    </span>
                    <h3 className="font-serif text-2xl font-bold text-amber-900">
                      {data.subscription.planName}
                    </h3>
                  </div>

                  <span
                    className={`inline-flex rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${
                      data.subscription.status === "active"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-amber-50 text-amber-800 border border-amber-200"
                    }`}
                  >
                    Status: {data.subscription.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 pt-2">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-stone-700">
                      <span>Catalogue Product Listings Allowance</span>
                      <span className="font-mono font-bold">
                        {data.subscription.listingsUsed} /{" "}
                        {data.subscription.listingsAllowed >= 999999
                          ? "Unlimited"
                          : data.subscription.listingsAllowed}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        className="h-full rounded-full bg-amber-700 transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            data.subscription.listingsAllowed > 0
                              ? (data.subscription.listingsUsed / data.subscription.listingsAllowed) * 100
                              : 0
                          )}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-stone-700">
                      <span>Showroom Staff &amp; Team Members</span>
                      <span className="font-mono font-bold">
                        {data.subscription.teamMembersUsed} /{" "}
                        {data.subscription.teamMembersAllowed >= 999999
                          ? "Unlimited"
                          : data.subscription.teamMembersAllowed}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        className="h-full rounded-full bg-stone-700 transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            data.subscription.teamMembersAllowed > 0
                              ? (data.subscription.teamMembersUsed / data.subscription.teamMembersAllowed) * 100
                              : 0
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {data.subscription.currentPeriodEnd && (
                  <div className="pt-3 border-t border-stone-100 text-xs text-stone-500 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-stone-400" />
                    <span>
                      Current billing period concludes on{" "}
                      <strong>{new Date(data.subscription.currentPeriodEnd).toLocaleDateString("en-IN")}</strong>.
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
