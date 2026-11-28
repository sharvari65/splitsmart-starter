'use client';

import { useEffect } from 'react';

export default function Error({ error, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="app-page">
      <section className="app-card" role="alert">
        <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>Something went wrong</h1>
        <p style={{ margin: '0 0 16px', color: 'var(--muted)', fontSize: 14 }}>
          SplitSmart hit a snag. Please try again.
        </p>
        <button
          onClick={reset}
          style={{
            width: '100%',
            border: 'none',
            borderRadius: 12,
            padding: '12px 16px',
            color: '#fff',
            fontSize: 15,
            fontWeight: 800,
            background: 'linear-gradient(135deg, var(--blue), var(--cyan))',
            cursor: 'pointer',
          }}
        >
          Try again
        </button>
      </section>
    </main>
  );
}
