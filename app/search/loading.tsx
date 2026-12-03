export default function SearchLoading() {
  return (
    <main className="page-shell" aria-label="Loading search catalogue">
      <div className="container-wide" style={{ paddingTop: 18 }}>
        <div className="search-hero-banner">
          <div className="skeleton-line skeleton-line--short" />
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line skeleton-line--wide" />
        </div>
        <div className="discovery-layout" aria-hidden="true">
          <div className="facet-sidebar">
            <div className="skeleton-line skeleton-line--short" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
            <div className="skeleton-line skeleton-line--wide" />
          </div>
          <div>
            <div className="products-grid">
              {Array.from({ length: 8 }, (_, i) => (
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
        </div>
      </div>
    </main>
  );
}

