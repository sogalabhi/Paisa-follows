"use client";

/**
 * Last-resort boundary: replaces the root layout, so it brings its own <html> and plain inline styles
 * (no fonts, Tailwind classes may not be available if the root layout itself failed).
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en-IN">
      <body style={{ margin: 0, background: "#F7F5F0", color: "#1C1C1A", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 448, margin: "0 auto", padding: "96px 24px" }}>
          <p style={{ fontSize: 14, color: "#6B6B66", margin: 0 }}>Error</p>
          <h1 style={{ fontSize: 30, fontWeight: 600, margin: "8px 0 0" }}>Something went wrong.</h1>
          <p style={{ color: "#6B6B66", marginTop: 12 }}>
            That didn&apos;t work, and nothing has been lost. Reload the page, or go back to your groups.
          </p>
          {error.digest ? <p style={{ fontSize: 12, color: "#6B6B66" }}>Reference: {error.digest}</p> : null}
          {/* a plain link on purpose: a full page load resets whatever state broke the root layout */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ display: "inline-block", marginTop: 24, background: "#1C1C1A", color: "#F7F5F0", padding: "12px 16px", borderRadius: 6, textDecoration: "none", fontSize: 14, fontWeight: 600 }}>
            Back to Groups
          </a>
        </main>
      </body>
    </html>
  );
}
