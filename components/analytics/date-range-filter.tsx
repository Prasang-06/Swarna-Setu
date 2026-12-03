"use client";

import React from "react";
import { AnalyticsPeriod } from "@/lib/analytics/types";

interface DateRangeFilterProps {
  period: AnalyticsPeriod;
  customStart?: string;
  customEnd?: string;
  onPeriodChange: (newPeriod: AnalyticsPeriod, customStart?: string, customEnd?: string) => void;
  isLoading?: boolean;
}

export function DateRangeFilter({
  period,
  customStart,
  customEnd,
  onPeriodChange,
  isLoading = false,
}: DateRangeFilterProps) {
  const [selectedPeriod, setSelectedPeriod] = React.useState<AnalyticsPeriod>(period);
  const [startDate, setStartDate] = React.useState<string>(customStart ?? "");
  const [endDate, setEndDate] = React.useState<string>(customEnd ?? "");

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value as AnalyticsPeriod;
    setSelectedPeriod(val);
    if (val !== "custom") {
      onPeriodChange(val);
    }
  };

  const handleCustomApply = () => {
    if (startDate && endDate) {
      onPeriodChange("custom", startDate, endDate);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative">
        <select
          value={selectedPeriod}
          onChange={handleSelectChange}
          disabled={isLoading}
          aria-label="Filter analytics date range"
          className="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 shadow-sm transition hover:border-amber-400 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500 disabled:opacity-50"
        >
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="last_7_days">Last 7 Days</option>
          <option value="last_30_days">Last 30 Days</option>
          <option value="last_90_days">Last 90 Days</option>
          <option value="this_month">This Month</option>
          <option value="previous_month">Previous Month</option>
          <option value="this_year">This Year</option>
          <option value="custom">Custom Date Range</option>
        </select>
      </div>

      {selectedPeriod === "custom" && (
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            disabled={isLoading}
            aria-label="Custom range start date"
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-700 focus:border-amber-500 focus:outline-none"
          />
          <span className="text-xs text-stone-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            disabled={isLoading}
            aria-label="Custom range end date"
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-700 focus:border-amber-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCustomApply}
            disabled={isLoading || !startDate || !endDate}
            className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
          >
            Apply
          </button>
        </div>
      )}
    </div>
  );
}
