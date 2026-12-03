export default function ProductDetailLoading() {
  return (
    <main className="page-shell" aria-label="Loading jewellery piece details">
      <div className="container-wide" style={{ paddingTop: 22, paddingBottom: 60 }}>
        <div className="skeleton-line skeleton-line--short" style={{ marginBottom: 20 }} />
        <div className="product-detail-hero" aria-hidden="true">
          <div className="skeleton-block" style={{ minHeight: 420, borderRadius: "var(--radius-lg)" }} />
          <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
            <div className="skeleton-line skeleton-line--short" />
            <div className="skeleton-line skeleton-line--title" />
            <div className="skeleton-line skeleton-line--wide" />
            <div className="skeleton-block" style={{ height: 120 }} />
            <div className="skeleton-line" />
            <div className="skeleton-line skeleton-line--wide" />
          </div>
        </div>
      </div>
    </main>
  );
}

