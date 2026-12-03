export default function CompareLoading() {
  return (
    <main className="page-shell" aria-label="Loading product comparison">
      <div className="container-wide" style={{ paddingTop: 24, paddingBottom: 60 }}>
        <div className="page-heading">
          <div className="skeleton-line skeleton-line--short" />
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line skeleton-line--wide" />
        </div>
        <div className="panel" aria-hidden="true">
          <div className="panel-body" style={{ display: "grid", gap: 14 }}>
            <div className="skeleton-block" style={{ height: 140 }} />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
            <div className="skeleton-line skeleton-line--wide" />
          </div>
        </div>
      </div>
    </main>
  );
}

