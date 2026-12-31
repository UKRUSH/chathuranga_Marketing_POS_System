import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
    // Product photos are resized in the browser, but leave headroom for one photo per request.
    serverActions: { bodySizeLimit: "4mb" },
  },
  cacheComponents: true,
  /**
   * Lifetimes for `"use cache"` reads (see lib/cache.ts). Every cached read is also tagged and
   * expired by the Server Action that changes its data, so these times only bound how stale a
   * figure can be when the change was made by another server instance.
   * - live: dashboard figures, menu counters, reports, notification bell. Older than 30 s →
   *   served at once and re-read in the background; unused for 5 min → re-read before serving.
   *   (The dashboard re-renders only when the live stream reports a change — no timer.)
   * - reference: names for pickers — teams, categories, areas, vehicles (minutes).
   * `stale` (client reuse) stays at the router's 30 s minimum so pages never feel out of date.
   */
  cacheLife: {
    live: { stale: 30, revalidate: 30, expire: 300 },
    reference: { stale: 30, revalidate: 300, expire: 3600 },
  },
  partialPrefetching: true,
  // PGlite ships WebAssembly + data files, pg uses native bindings and pdfkit reads its font
  // files from disk: load them from node_modules.
  serverExternalPackages: ["@electric-sql/pglite", "pg", "pdfkit"],
  // The PDF report export reads the company logo from public/ at runtime.
  outputFileTracingIncludes: {
    "/samples/report": ["./public/brand/letterhead-header.png"],
    "/outlat/financial-report": ["./public/brand/letterhead-header.png"],
    "/api/reports/*": ["./public/brand/cms-logo.png"],
  },
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    return [{ source: "/", destination: "/dashboard", permanent: false }];
  },
};

export default nextConfig;
