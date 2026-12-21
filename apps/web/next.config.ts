import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@hex/core", "@hex/db", "@hex/adapters"],
};

export default nextConfig;
