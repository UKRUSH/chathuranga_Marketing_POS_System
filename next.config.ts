import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
    // Product photos are resized in the browser, but leave headroom for one photo per request.
    serverActions: { bodySizeLimit: "4mb" },
  },
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite ships WebAssembly + data files, pg uses native bindings and pdfkit reads its font
  // files from disk: load them from node_modules.
  serverExternalPackages: ["@electric-sql/pglite", "pg", "pdfkit"],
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
