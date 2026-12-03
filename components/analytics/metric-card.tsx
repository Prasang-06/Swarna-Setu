"use client";

import React from "react";
import { MetricWithComparison } from "@/lib/analytics/types";

interface MetricCardProps {
  title: string;
  metric: MetricWithComparison;
  isCurrency?: boolean;
  subtitle?: string;
  comparisonLabel?: string;
}

export function MetricCard({
  title,
  metric,
  isCurrency = false,
  subtitle,
  comparisonLabel = "vs previous period",
}: MetricCardProps) {
  const formatVal = (val: number) => {
    if (isCurrency) {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0,
      }).format(val);
    }
    return new Intl.NumberFormat("en-IN").format(val);
  };

  const isPositive = metric.delta > 0;
  const isNegative = metric.delta < 0;

  return (
    <div className="rounded-xl border border-amber-200/60 bg-white p-5 shadow-sm transition-all hover:border-amber-300 hover:shadow-md">
      <div className="flex items-center justify-between text-xs font-medium text-stone-500 uppercase tracking-wider">
        <span>{title}</span>
        {metric.deltaPercentage !== null && (
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
              isPositive
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : isNegative
                ? "bg-rose-50 text-rose-700 border border-rose-200"
                : "bg-stone-50 text-stone-600 border border-stone-200"
            }`}
          >
            {isPositive ? "↑ +" : isNegative ? "↓ " : ""}
            {metric.deltaPercentage}%
          </span>
        )}
      </div>

      <div className="mt-3">
        <span className="font-serif text-2xl font-bold tracking-tight text-stone-900 md:text-3xl">
          {formatVal(metric.current)}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-stone-500">
        <span>
          Previous: <strong className="font-semibold text-stone-700">{formatVal(metric.previous)}</strong>
        </span>
        <span className="text-[11px] text-stone-400">{comparisonLabel}</span>
      </div>

      {subtitle && (
        <p className="mt-2 text-xs text-stone-400 border-t border-stone-100 pt-2">{subtitle}</p>
      )}
    </div>
  );
}
