"use client";

import React, { useState } from "react";
import { TimeSeriesPoint } from "@/lib/analytics/types";

interface TrendLineChartProps {
  data: TimeSeriesPoint[];
  title?: string;
  metricKey?: "revenue" | "orders" | "views" | "enquiries";
  isCurrency?: boolean;
  color?: string;
}

export function TrendLineChart({
  data,
  title = "Performance Trend",
  metricKey = "revenue",
  isCurrency = true,
  color = "#B38738", // AURIVON gold
}: TrendLineChartProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/50 p-6 text-sm text-stone-400">
        No trend data available for the selected period
      </div>
    );
  }

  const values = data.map((d) => d[metricKey]);
  const maxValue = Math.max(...values, 1);
  const minValue = 0;

  const width = 600;
  const height = 220;
  const paddingX = 40;
  const paddingY = 30;

  const innerWidth = width - paddingX * 2;
  const innerHeight = height - paddingY * 2;

  // Generate SVG path points
  const points = data.map((d, index) => {
    const x = paddingX + (index / (data.length - 1 || 1)) * innerWidth;
    const y = height - paddingY - (d[metricKey] / maxValue) * innerHeight;
    return { x, y, point: d };
  });

  const pathD = points.reduce((acc, p, i) => {
    return i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
  }, "");

  const areaD = `${pathD} L ${points[points.length - 1].x} ${height - paddingY} L ${points[0].x} ${height - paddingY} Z`;

  const formatTooltipVal = (val: number) => {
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
    <div className="relative rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between pb-3">
        <h4 className="font-serif text-base font-semibold text-stone-800">{title}</h4>
        {hoverIndex !== null && points[hoverIndex] && (
          <div className="text-right">
            <span className="text-xs text-stone-500">{points[hoverIndex].point.label}: </span>
            <span className="font-mono text-sm font-bold text-amber-900">
              {formatTooltipVal(points[hoverIndex].point[metricKey])}
            </span>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[500px] overflow-visible"
          aria-label={title}
        >
          <defs>
            <linearGradient id={`grad-${metricKey}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={color} stopOpacity="0.25" />
              <stop offset="100%" stopColor={color} stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = height - paddingY - ratio * innerHeight;
            return (
              <g key={ratio}>
                <line
                  x1={paddingX}
                  y1={y}
                  x2={width - paddingX}
                  y2={y}
                  stroke="#E7E5E4"
                  strokeDasharray="3 3"
                />
                <text
                  x={paddingX - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#78716C"
                >
                  {isCurrency
                    ? `₹${Math.round((maxValue * ratio) / 1000)}k`
                    : Math.round(maxValue * ratio)}
                </text>
              </g>
            );
          })}

          {/* Shaded Area */}
          <path d={areaD} fill={`url(#grad-${metricKey})`} />

          {/* Line Path */}
          <path
            d={pathD}
            fill="none"
            stroke={color}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Data Points */}
          {points.map((p, idx) => {
            const isHovered = hoverIndex === idx;
            return (
              <g key={idx}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isHovered ? 5.5 : 3}
                  fill={isHovered ? "#722631" : color}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                  className="cursor-pointer transition-all duration-150"
                  onMouseEnter={() => setHoverIndex(idx)}
                  onMouseLeave={() => setHoverIndex(null)}
                />
                {/* X-axis date labels */}
                {idx % Math.ceil(points.length / 7) === 0 && (
                  <text
                    x={p.x}
                    y={height - paddingY + 16}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#78716C"
                  >
                    {p.point.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
