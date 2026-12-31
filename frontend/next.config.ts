import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  allowedDevOrigins: (process.env.NEXT_DEV_ALLOWED_ORIGINS ?? "127.0.0.1")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  experimental: {
    useTypeScriptCli: false,
  },
};

export default nextConfig;
