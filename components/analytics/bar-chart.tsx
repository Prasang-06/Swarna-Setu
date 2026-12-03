"use client";

import React from "react";

interface BarChartItem {
  label: string;
  value: number;
  secondaryValue?: string | number;
  percentage?: number;
}

interface BarChartProps {
  data: BarChartItem[];
  title?: string;
  isCurrency?: boolean;
  barColor?: string;
}

export function BarChart({
  data,
  title = "Breakdown",
  isCurrency = true,
  barColor = "#722631", // AURIVON Burgundy
}: BarChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/50 p-6 text-sm text-stone-400">
        No breakdown data available
      </div>
    );
  }

  const maxValue = Math.max(...data.map((d) => d.value), 1);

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

  return (
    <div className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      {title && <h4 className="font-serif text-base font-semibold text-stone-800 pb-3">{title}</h4>}

      <div className="space-y-3.5">
        {data.map((item, idx) => {
          const widthPct = Math.min(100, Math.max(2, (item.value / maxValue) * 100));

          return (
            <div key={idx} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700 truncate max-w-[200px]">
                  {item.label}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-stone-900">
                    {formatVal(item.value)}
                  </span>
                  {item.percentage !== undefined && (
                    <span className="text-[11px] text-stone-400">({item.percentage}%)</span>
                  )}
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${widthPct}%`,
                    backgroundColor: barColor,
                  }}
                />
              </div>

              {item.secondaryValue !== undefined && (
                <div className="text-[11px] text-stone-400 text-right">
                  {item.secondaryValue}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
