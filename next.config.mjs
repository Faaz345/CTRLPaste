import path from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.resolve(process.cwd()),
  transpilePackages: ["three"],
  // Enable Cloudflare Workers output via OpenNext
  output: "export",
  experimental: {
    // Required for OpenNext Cloudflare adapter
    serverComponentsExternalPackages: ["ws", "pg"],
  },
};

export default nextConfig;
