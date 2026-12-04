"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Layers,
  Plus,
  Scale,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { getPublicCompareProductsAction } from "@/actions/discovery";
import { useDemoStore } from "@/components/demo-store";
import { SiteFooter } from "@/components/site-footer";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingState } from "@/components/ui/loading-state";
import { getProductPathId, getProductPrimaryImage } from "@/lib/catalogue/formatters";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import type { CompareMatrixResult, CompareMatrixRow } from "@/lib/discovery/types";

const GROUP_LABELS: Record<CompareMatrixRow["group"], string> = {
  core: "Pricing, Weight & Availability",
  metal: "Metal & Purity Specifications",
  stones: "Stones & Certification",
  category_spec: "Category-Specific Details",
  showroom: "Verified Showroom Details",
};

const EMPTY_MATRIX: CompareMatrixResult = {
  products: [],
  requestedCount: 0,
  missingOrUnavailableCount: 0,
  crossCategoryWarning: false,
  rows: [],
};

export function CompareView() {
  const { compareIds, hydrated, toggleCompare, clearCompare, addToCart } = useDemoStore();
  const [matrix, setMatrix] = useState<CompareMatrixResult>(EMPTY_MATRIX);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const idsKey = compareIds.join(",");

  async function loadCompareMatrix() {
    if (!hydrated) return;
    if (compareIds.length === 0) {
      setMatrix(EMPTY_MATRIX);
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getPublicCompareProductsAction(compareIds);
      if (res.success) {
        setMatrix(res.data);
        if (res.data.products.length >= 2) {
          trackClientAnalyticsEvent({
            eventName: "product_compare",
            productId: res.data.products[0]?.id ?? null,
            metadata: { count: res.data.products.length },
          });
        }
      } else {
        setErrorMsg(res.error.message || "Unable to load product comparison.");
      }
    } catch {
      setErrorMsg("Unable to fetch product comparison data right now.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCompareMatrix();
  }, [hydrated, idsKey]);

  const comparedProducts = matrix.products;
  const rows = matrix.rows;

  const rowsByGroup: Array<{
    group: CompareMatrixRow["group"];
    label: string;
    items: CompareMatrixRow[];
  }> = [];

  for (const row of rows) {
    const existing = rowsByGroup.find((g) => g.group === row.group);
    if (existing) {
      existing.items.push(row);
    } else {
      rowsByGroup.push({
        group: row.group,
        label: GROUP_LABELS[row.group],
        items: [row],
      });
    }
  }

  return (
    <>
      <main className="page-shell" id="main-content" style={{ paddingBottom: 60 }}>
        <div className="container-wide" style={{ paddingTop: 22 }}>
          <div className="page-heading" style={{ paddingTop: 0 }}>
            <div className="pdp-breadcrumb">
              <Link href="/">Home</Link>
              <ChevronRight size={12} />
              <Link href="/search">Catalogue</Link>
              <ChevronRight size={12} />
              <span style={{ color: "var(--ink)", fontWeight: 600 }}>
                Product Comparison
              </span>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                flexWrap: "wrap",
                gap: 16,
              }}
            >
              <div>
                <span className="hero-eyebrow" style={{ marginBottom: 6 }}>
                  Adaptive Specification &amp; Showroom Matrix
                </span>
                <h1>Compare Jewellery Pieces</h1>
                <p
                  style={{
                    color: "var(--muted)",
                    maxWidth: 680,
                    fontSize: 13,
                    lineHeight: 1.8,
                  }}
                >
                  Inspect up to 4 pieces side-by-side. Category-specific attributes adapt automatically to each piece&apos;s classification, highlighting meaningful specification differences.
                </p>
              </div>

              {comparedProducts.length > 0 && (
                <div style={{ display: "flex", gap: 10 }}>
                  <Link href="/search" className="button button--light button--sm">
                    <Plus size={13} /> Add Pieces
                  </Link>
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    onClick={clearCompare}
                  >
                    <Trash2 size={13} /> Clear All
                  </button>
                </div>
              )}
            </div>
          </div>

          {matrix.missingOrUnavailableCount > 0 && (
            <div
              className="inline-note"
              style={{
                marginBottom: 16,
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>
                {matrix.missingOrUnavailableCount} previously selected item
                {matrix.missingOrUnavailableCount > 1 ? "s are" : " is"} no longer publicly available and {matrix.missingOrUnavailableCount > 1 ? "were" : "was"} omitted cleanly.
              </span>
            </div>
          )}

          {matrix.crossCategoryWarning && comparedProducts.length > 1 && (
            <div
              style={{
                background: "var(--paper-2)",
                border: "1px solid var(--gold)",
                borderRadius: "var(--radius)",
                padding: "12px 16px",
                marginBottom: 20,
                display: "flex",
                alignItems: "center",
                gap: 10,
                fontSize: 12.5,
              }}
            >
              <AlertTriangle size={16} color="var(--gold-dark)" style={{ flexShrink: 0 }} />
              <span>
                <strong>Comparing Different Categories:</strong> Attributes that do not belong to a piece&apos;s category schema are clearly marked <em>N/A</em> so they are not confused with missing data.
              </span>
            </div>
          )}

          <div
            style={{
              background: "var(--gold-soft)",
              border: "1px solid var(--line)",
              borderRadius: 14,
              padding: "14px 18px",
              marginBottom: 26,
              display: "flex",
              alignItems: "flex-start",
              gap: 12,
            }}
          >
            <Scale
              size={20}
              color="var(--gold-dark)"
              style={{ flexShrink: 0, marginTop: 2 }}
            />
            <div style={{ fontSize: 12.5, lineHeight: 1.65 }}>
              <strong style={{ color: "var(--gold-dark)", display: "block", marginBottom: 2 }}>
                Specification Comparison Guidance
              </strong>
              Verified weights, metal purities, gemstone inclusions, and showroom estimate bases are compared directly from approved listings. Highlighted rows indicate differences across the selected pieces.
            </div>
          </div>

          {loading ? (
            <LoadingState message="Loading comparison matrix..." />
          ) : errorMsg ? (
            <ErrorState
              title="Could not load comparison matrix"
              message={errorMsg}
              onRetry={() => void loadCompareMatrix()}
            />
          ) : comparedProducts.length === 0 ? (
            <div className="panel" style={{ textAlign: "center", padding: "60px 20px" }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: "50%",
                  background: "var(--paper-2)",
                  display: "grid",
                  placeItems: "center",
                  margin: "0 auto 16px",
                  color: "var(--muted)",
                }}
              >
                <Layers size={28} />
              </div>
              <h2 style={{ fontSize: 20, marginBottom: 8 }}>
                No Jewellery Pieces Selected for Comparison
              </h2>
              <p
                style={{
                  color: "var(--muted)",
                  maxWidth: 460,
                  margin: "0 auto 20px",
                  fontSize: 13,
                  lineHeight: 1.6,
                }}
              >
                Browse the Nagpur marketplace and tap the scale icon on up to 4 pieces to compare them here side-by-side.
              </p>
              <Link href="/search" className="button button--gold">
                Explore Nagpur Collection <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table
                className="data-table"
                style={{
                  width: "100%",
                  minWidth: 740,
                  borderCollapse: "separate",
                  borderSpacing: 0,
                  borderRadius: 12,
                  overflow: "hidden",
                  border: "1px solid var(--line)",
                }}
              >
                <thead>
                  <tr>
                    <th
                      style={{
                        width: 220,
                        background: "var(--paper-2)",
                        verticalAlign: "bottom",
                        padding: 18,
                      }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          textTransform: "uppercase",
                          letterSpacing: "0.05em",
                          color: "var(--muted)",
                        }}
                      >
                        Specification
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>
                        Comparing {comparedProducts.length} Piece
                        {comparedProducts.length > 1 ? "s" : ""}
                      </div>
                    </th>

                    {comparedProducts.map((p) => {
                      const imgAlt =
                        p.images?.find((img) => img.isPrimary)?.altText ||
                        p.images?.[0]?.altText ||
                        p.title;
                      return (
                        <th
                          key={p.id}
                          style={{
                            width: `${Math.floor(100 / (comparedProducts.length + 1))}%`,
                            minWidth: 200,
                            background: "var(--paper)",
                            verticalAlign: "top",
                            padding: 16,
                            borderLeft: "1px solid var(--line)",
                          }}
                        >
                          <div style={{ position: "relative", marginBottom: 12 }}>
                            <img
                              src={getProductPrimaryImage(p)}
                              alt={imgAlt}
                              decoding="async"
                              style={{
                                width: "100%",
                                height: 140,
                                objectFit: "cover",
                                borderRadius: 10,
                                background: "var(--paper-2)",
                              }}
                            />
                            <button
                              type="button"
                              className="icon-button"
                              style={{
                                position: "absolute",
                                top: 6,
                                right: 6,
                                background: "rgba(0,0,0,0.65)",
                                color: "#fff",
                                width: 26,
                                height: 26,
                              }}
                              onClick={() => toggleCompare(p.id)}
                              aria-label={`Remove ${p.title} from comparison`}
                              title="Remove from comparison"
                            >
                              <X size={14} />
                            </button>
                          </div>

                          <strong
                            style={{
                              fontSize: 15,
                              display: "block",
                              lineHeight: 1.3,
                              marginBottom: 8,
                            }}
                          >
                            {p.title}
                          </strong>

                          <Link
                            href={`/product/${getProductPathId(p)}`}
                            className="button button--light button--sm"
                            style={{ width: "100%", justifyContent: "center" }}
                          >
                            View Piece &rarr;
                          </Link>
                        </th>
                      );
                    })}
                  </tr>
                </thead>

                <tbody>
                  {rowsByGroup.map((grp) => (
                    <Fragment key={grp.group}>
                      <tr>
                        <td
                          colSpan={comparedProducts.length + 1}
                          style={{
                            background: "var(--paper-2)",
                            fontSize: 11,
                            fontWeight: 800,
                            letterSpacing: "0.08em",
                            textTransform: "uppercase",
                            color: "var(--gold-dark)",
                            padding: "10px 14px",
                          }}
                        >
                          {grp.label}
                        </td>
                      </tr>
                      {grp.items.map((row) => (
                        <tr
                          key={row.key}
                          className={row.hasDifferences ? "compare-diff-row" : undefined}
                        >
                          <td style={{ background: "var(--paper-2)", fontWeight: 600 }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                              <span>{row.label}</span>
                              {row.hasDifferences && (
                                <span className="badge badge--gold" style={{ fontSize: 9 }}>
                                  Diff
                                </span>
                              )}
                            </div>
                          </td>
                          {row.values.map((cell) => (
                            <td
                              key={`${row.key}-${cell.productId}`}
                              className={
                                cell.applicability === "not_applicable"
                                  ? "compare-na-cell"
                                  : undefined
                              }
                              style={{ borderLeft: "1px solid var(--line)" }}
                            >
                              {cell.applicability === "not_applicable" ? (
                                <span>{cell.displayValue}</span>
                              ) : cell.applicability === "not_specified" ? (
                                <span style={{ color: "var(--muted)" }}>
                                  {cell.displayValue || "Not specified"}
                                </span>
                              ) : (
                                <strong>{cell.displayValue}</strong>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </Fragment>
                  ))}

                  <tr>
                    <td style={{ background: "var(--paper-2)", fontWeight: 600 }}>
                      Action
                    </td>
                    {comparedProducts.map((p) => {
                      const policy = resolveProductPurchasePolicy(p);
                      return (
                        <td
                          key={`act-${p.id}`}
                          style={{ borderLeft: "1px solid var(--line)", padding: 16 }}
                        >
                          {policy.canDirectBuy ? (
                            <div style={{ display: "grid", gap: 6 }}>
                              <Link
                                href={`/checkout?productId=${p.id}&qty=1`}
                                className="button button--gold button--sm"
                                style={{ width: "100%", justifyContent: "center" }}
                              >
                                Buy Now &rarr;
                              </Link>
                              <button
                                type="button"
                                className="button button--light button--sm"
                                style={{ width: "100%", justifyContent: "center" }}
                                onClick={() => addToCart(p.id, 1)}
                              >
                                <ShoppingBag size={12} /> Add to Cart
                              </button>
                            </div>
                          ) : policy.primaryAction === "unavailable" ? (
                            <Link
                              href={`/product/${getProductPathId(p)}`}
                              className="button button--light button--sm"
                              style={{ width: "100%", justifyContent: "center" }}
                            >
                              {policy.directBuyDisabledReason || "Unavailable"}
                            </Link>
                          ) : (
                            <Link
                              href={`/product/${getProductPathId(p)}`}
                              className="button button--gold button--sm"
                              style={{ width: "100%", justifyContent: "center" }}
                            >
                              Request Quotation &rarr;
                            </Link>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
