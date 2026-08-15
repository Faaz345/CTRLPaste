import path from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.resolve(process.cwd()),
  transpilePackages: ["three"],
  // OpenNext Cloudflare handles the build output - no need for "export"
  experimental: {
    // Required for OpenNext Cloudflare adapter
    serverComponentsExternalPackages: ["ws", "pg"],
    serverExternalPackages: ["ws", "pg"],
  },
};

export default nextConfig;
