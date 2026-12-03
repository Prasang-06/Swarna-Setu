export default function ShopProfileLoading() {
  return (
    <main className="page-shell" aria-label="Loading showroom profile">
      <div className="container-wide" style={{ paddingTop: 20, paddingBottom: 60 }}>
        <div className="skeleton-block" style={{ height: 240, borderRadius: "var(--radius-lg)", marginBottom: 32 }} />
        <div className="products-grid" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="product-card">
              <div className="skeleton-block" />
              <div style={{ padding: 14 }}>
                <div className="skeleton-line skeleton-line--short" />
                <div className="skeleton-line" />
                <div className="skeleton-line skeleton-line--wide" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

