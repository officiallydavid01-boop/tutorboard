import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The preview host forwards requests through a proxy, so Server Actions must trust it.
  experimental: {
    serverActions: {
      allowedOrigins: ["*.freebuff.site", "*.agent37.app"],
    },
  },
  allowedDevOrigins: ["*.freebuff.site", "*.agent37.app"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
