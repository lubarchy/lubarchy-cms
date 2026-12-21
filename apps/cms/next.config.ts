import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@lubarchy/core", "@lubarchy/plugin-sdk"],
};

export default nextConfig;
