import { AnalyticsPeriod, DateRange, MetricWithComparison } from "./types";

/**
 * Calculates current and previous equivalent date ranges for analytics queries.
 * Operates in UTC to maintain absolute consistency between client and PostgreSQL.
 */
export function calculateDateRange(
  period: AnalyticsPeriod = "last_30_days",
  customStart?: string,
  customEnd?: string
): DateRange {
  const now = new Date();

  let start: Date;
  let end: Date = new Date(now.getTime());
  let label = "Last 30 Days";

  switch (period) {
    case "today": {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      label = "Today";
      break;
    }
    case "yesterday": {
      const yesterday = new Date(now);
      yesterday.setDate(now.getDate() - 1);
      start = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 0, 0, 0, 0);
      end = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 23, 59, 59, 999);
      label = "Yesterday";
      break;
    }
    case "last_7_days": {
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      label = "Last 7 Days";
      break;
    }
    case "last_30_days": {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      label = "Last 30 Days";
      break;
    }
    case "last_90_days": {
      start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      label = "Last 90 Days";
      break;
    }
    case "this_month": {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      label = "This Month";
      break;
    }
    case "previous_month": {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      label = "Previous Month";
      break;
    }
    case "this_year": {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      label = "This Year";
      break;
    }
    case "custom": {
      if (customStart && customEnd) {
        start = new Date(customStart);
        end = new Date(customEnd);
        if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
          start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          end = new Date(now.getTime());
          label = "Last 30 Days (Fallback)";
        } else {
          label = `${start.toISOString().split("T")[0]} to ${end.toISOString().split("T")[0]}`;
        }
      } else {
        start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        label = "Last 30 Days";
      }
      break;
    }
    default: {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      label = "Last 30 Days";
      break;
    }
  }

  // Calculate equivalent previous period
  const durationMs = end.getTime() - start.getTime();
  const previousEnd = new Date(start.getTime() - 1);
  const previousStart = new Date(start.getTime() - durationMs);

  return {
    start,
    end,
    previousStart,
    previousEnd,
    label,
    period,
  };
}

/**
 * Computes difference, delta, and percentage change between current and previous periods.
 */
export function computeMetricWithComparison(
  current: number,
  previous: number
): MetricWithComparison {
  const delta = current - previous;
  let deltaPercentage: number | null = null;

  if (previous > 0) {
    deltaPercentage = Math.round(((current - previous) / previous) * 1000) / 10;
  } else if (current > 0) {
    deltaPercentage = 100.0;
  } else {
    deltaPercentage = 0.0;
  }

  return {
    current,
    previous,
    delta,
    deltaPercentage,
  };
}

/**
 * Generates an array of day buckets between start and end.
 */
export function generateDayBuckets(start: Date, end: Date): Array<{ key: string; label: string }> {
  const buckets: Array<{ key: string; label: string }> = [];
  const current = new Date(start);
  current.setHours(0, 0, 0, 0);

  const targetEnd = new Date(end);
  targetEnd.setHours(23, 59, 59, 999);

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  while (current <= targetEnd) {
    const key = current.toISOString().split("T")[0];
    const label = `${monthNames[current.getMonth()]} ${current.getDate()}`;
    buckets.push({ key, label });
    current.setDate(current.getDate() + 1);
  }

  return buckets;
}
