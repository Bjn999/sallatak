import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep recently visited route bundles available for longer in development.
  // This prevents stale prefetches when jumping between dashboard pages.
  onDemandEntries: {
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 20,
  },
};

export default nextConfig;
