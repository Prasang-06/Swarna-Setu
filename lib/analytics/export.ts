import "server-only";
import { db } from "@/lib/db";
import { ExportCsvInput, ExportCsvResult } from "./types";
import { calculateDateRange } from "./dates";

/**
 * Escapes cell content against CSV formula injection (DDE attacks)
 * and CSV formatting rules (RFC 4180).
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }

  let str = String(value);

  // CSV Formula Injection mitigation: if cell begins with dangerous spreadsheet formula characters,
  // prefix with a single quote (') to force spreadsheet software to treat it as plain text.
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  // If the cell contains quotes, commas, or newlines, quote the value and double any existing quotes
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

/**
 * Converts headers and rows into RFC 4180 compliant CSV string.
 */
export function buildCsvString(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const headerLine = headers.map(sanitizeCsvCell).join(",");
  const rowLines = rows.map((row) => row.map(sanitizeCsvCell).join(","));
  return [headerLine, ...rowLines].join("\r\n");
}

/**
 * Generates downloadable CSV reports for jewellers or platform administrators.
 */
export async function generateAnalyticsCsv(input: ExportCsvInput): Promise<ExportCsvResult> {
  const dateRange = calculateDateRange(input.period ?? "last_30_days", input.customStart, input.customEnd);
  const { start, end } = dateRange;
  const timestampStr = new Date().toISOString().split("T")[0];

  switch (input.reportType) {
    case "products_performance": {
      if (!input.shopId) throw new Error("Shop boundary identifier is required for jeweller report.");

      const [products, viewsAgg, wishlistAgg, orderItemsAgg] = await Promise.all([
        db.product.findMany({
          where: { shopId: input.shopId },
          select: {
            id: true,
            title: true,
            sku: true,
            status: true,
            category: { select: { name: true } },
            inventoryItems: { select: { quantityAvailable: true } },
          },
        }),
        db.analyticsEvent.groupBy({
          by: ["productId"],
          where: {
            shopId: input.shopId,
            productId: { not: null },
            eventName: "product_view",
            createdAt: { gte: start, lte: end },
          },
          _count: { id: true },
        }),
        db.customerWishlistItem.groupBy({
          by: ["productId"],
          where: {
            product: { shopId: input.shopId },
            createdAt: { gte: start, lte: end },
          },
          _count: { id: true },
        }),
        db.orderItem.groupBy({
          by: ["productId"],
          where: {
            shopId: input.shopId,
            createdAt: { gte: start, lte: end },
          },
          _count: { id: true },
          _sum: { totalPrice: true },
        }),
      ]);

      const viewsMap = new Map(viewsAgg.map((v) => [v.productId!, v._count.id]));
      const wishMap = new Map(wishlistAgg.map((w) => [w.productId, w._count.id]));
      const ordersMap = new Map(
        orderItemsAgg.map((o) => [
          o.productId,
          { count: o._count.id, revenue: Number(o._sum.totalPrice ?? 0) },
        ])
      );

      const headers = [
        "Product ID",
        "Title",
        "SKU",
        "Category",
        "Status",
        "Stock Available",
        "Views",
        "Wishlist Saves",
        "Orders Count",
        "Total Revenue (INR)",
      ];

      const rows = products.map((p) => {
        const orderData = ordersMap.get(p.id) ?? { count: 0, revenue: 0 };
        const available = p.inventoryItems.reduce((acc, inv) => acc + inv.quantityAvailable, 0);

        return [
          p.id,
          p.title,
          p.sku ?? "N/A",
          p.category?.name ?? "Uncategorized",
          p.status,
          available,
          viewsMap.get(p.id) ?? 0,
          wishMap.get(p.id) ?? 0,
          orderData.count,
          Math.round(orderData.revenue * 100) / 100,
        ];
      });

      return {
        fileName: `aurivon-products-performance-${timestampStr}.csv`,
        csvContent: buildCsvString(headers, rows),
        rowCount: rows.length,
      };
    }

    case "orders_summary": {
      if (!input.shopId) throw new Error("Shop boundary identifier is required for jeweller report.");

      const orders = await db.order.findMany({
        where: { shopId: input.shopId, createdAt: { gte: start, lte: end } },
        include: {
          customer: { select: { displayName: true, email: true } },
          items: { select: { id: true } },
        },
        orderBy: { createdAt: "desc" },
      });

      const headers = [
        "Order ID",
        "Order Reference",
        "Created Date",
        "Customer Name",
        "Customer Email",
        "Items Count",
        "Total Amount (INR)",
        "Payment Status",
        "Order Status",
        "Fulfilment Type",
      ];

      const rows = orders.map((o) => [
        o.id,
        o.orderNumber,
        o.createdAt.toISOString(),
        o.customer.displayName ?? "Customer",
        o.customer.email ?? "N/A",
        o.items.length,
        Number(o.totalAmount),
        o.paymentStatus,
        o.status,
        o.fulfilmentType,
      ]);

      return {
        fileName: `aurivon-orders-summary-${timestampStr}.csv`,
        csvContent: buildCsvString(headers, rows),
        rowCount: rows.length,
      };
    }

    case "inventory_health": {
      if (!input.shopId) throw new Error("Shop boundary identifier is required for jeweller report.");

      const inventory = await db.productInventory.findMany({
        where: { shopId: input.shopId },
        include: {
          product: { select: { title: true, sku: true, status: true } },
          branch: { select: { name: true } },
        },
      });

      const headers = [
        "Inventory ID",
        "SKU",
        "Product Title",
        "Branch Name",
        "Quantity On Hand",
        "Quantity Reserved",
        "Quantity Available",
        "Low Stock Threshold",
        "Stock Status",
      ];

      const rows = inventory.map((inv) => {
        const threshold = inv.lowStockThreshold ?? 2;
        let status = "IN_STOCK";
        if (inv.quantityAvailable <= 0) {
          status = "OUT_OF_STOCK";
        } else if (inv.quantityAvailable <= threshold) {
          status = "LOW_STOCK";
        }

        return [
          inv.id,
          inv.product.sku ?? "N/A",
          inv.product.title,
          inv.branch?.name ?? "Main Showroom",
          inv.quantityOnHand,
          inv.quantityReserved,
          inv.quantityAvailable,
          threshold,
          status,
        ];
      });

      return {
        fileName: `aurivon-inventory-health-${timestampStr}.csv`,
        csvContent: buildCsvString(headers, rows),
        rowCount: rows.length,
      };
    }

    case "platform_summary": {
      const [usersCount, shopsCount, productsCount, ordersCount, orderRows, payments] =
        await Promise.all([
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
        ]);

      const gov = orderRows.reduce((acc, o) => acc + Number(o.totalAmount), 0);
      const collections = payments.reduce((acc, p) => acc + Number(p.amount), 0);

      const headers = ["Metric Name", "Value", "Period", "Generated At"];
      const rows = [
        ["Total Platform Users", usersCount, dateRange.label, timestampStr],
        ["Verified Jewellers", shopsCount, dateRange.label, timestampStr],
        ["Active Products in Catalogue", productsCount, dateRange.label, timestampStr],
        ["Total Orders in Period", ordersCount, dateRange.label, timestampStr],
        ["Gross Marketplace Order Value (INR)", Math.round(gov * 100) / 100, dateRange.label, timestampStr],
        ["Verified Payment Collections (INR)", Math.round(collections * 100) / 100, dateRange.label, timestampStr],
      ];

      return {
        fileName: `aurivon-platform-summary-${timestampStr}.csv`,
        csvContent: buildCsvString(headers, rows),
        rowCount: rows.length,
      };
    }

    case "jeweller_leaderboard": {
      const shops = await db.shop.findMany({
        select: {
          id: true,
          displayName: true,
          slug: true,
          legalName: true,
          verificationStatus: true,
          sellingStatus: true,
          _count: { select: { products: { where: { status: "active" } } } },
        },
      });

      const [ordersAgg, paymentsAgg] = await Promise.all([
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

      const ordersMap = new Map(
        ordersAgg.map((o) => [o.shopId, { count: o._count.id, gov: Number(o._sum.totalAmount ?? 0) }])
      );
      const paymentsMap = new Map(
        paymentsAgg.map((p) => [p.shopId, Number(p._sum.amount ?? 0)])
      );

      const headers = [
        "Shop ID",
        "Display Name",
        "Slug",
        "Legal Name",
        "Verification Status",
        "Selling Status",
        "Active Products",
        "Orders in Period",
        "Gross Order Value (INR)",
        "Verified Collections (INR)",
      ];

      const rows = shops.map((s) => {
        const o = ordersMap.get(s.id) ?? { count: 0, gov: 0 };
        const collections = paymentsMap.get(s.id) ?? 0;

        return [
          s.id,
          s.displayName,
          s.slug,
          s.legalName ?? "N/A",
          s.verificationStatus,
          s.sellingStatus,
          s._count.products,
          o.count,
          Math.round(o.gov * 100) / 100,
          Math.round(collections * 100) / 100,
        ];
      });

      return {
        fileName: `aurivon-jeweller-leaderboard-${timestampStr}.csv`,
        csvContent: buildCsvString(headers, rows),
        rowCount: rows.length,
      };
    }

    case "subscriptions_report": {
      const subs = await db.shopSubscription.findMany({
        include: {
          shop: { select: { displayName: true, slug: true } },
          plan: { select: { name: true, price: true, billingInterval: true } },
          payments: {
            where: { status: { in: ["completed", "manual_verified"] } },
            select: { amount: true },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      const headers = [
        "Subscription ID",
        "Showroom Name",
        "Showroom Slug",
        "Plan Name",
        "Status",
        "Plan Price (INR)",
        "Billing Interval",
        "Current Period Start",
        "Current Period End",
        "Total Collected (INR)",
      ];

      const rows = subs.map((s) => {
        const totalPaid = s.payments.reduce((acc, p) => acc + Number(p.amount), 0);
        return [
          s.id,
          s.shop.displayName,
          s.shop.slug,
          s.plan.name,
          s.status,
          Number(s.plan.price),
          s.plan.billingInterval,
          s.currentPeriodStart ? s.currentPeriodStart.toISOString() : "N/A",
          s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : "N/A",
          Math.round(totalPaid * 100) / 100,
        ];
      });

      return {
        fileName: `aurivon-subscriptions-report-${timestampStr}.csv`,
        csvContent: buildCsvString(headers, rows),
        rowCount: rows.length,
      };
    }

    default:
      throw new Error(`Unsupported export report type: ${input.reportType}`);
  }
}
