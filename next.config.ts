import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    cpus: 1,
    parallelServerBuildTraces: false,
    parallelServerCompiles: false,
    webpackBuildWorker: false,
    webpackMemoryOptimizations: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
  outputFileTracingExcludes: {
    "*": [
      "./.claude/**",
      "./.git/**",
      "./.next/**",
      "./app/agent-research/**",
      "./artifacts/**",
      "./data-collection/**",
      "./e2e/screenshots/**",
      "./playwright-report/**",
      "./public/agent-research/**",
      "./test-results/**",
      "./uploads/**",
    ],
  },
  serverExternalPackages: [],
};

export default nextConfig;
