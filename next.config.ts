import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "@electric-sql/pglite",
    "@neondatabase/serverless",
    "ws",
    "bcryptjs",
    "exceljs",
    "pdf-lib",
    "qrcode",
    "cloudinary",
  ],
  outputFileTracingIncludes: {
    "/**/*": ["./drizzle/**/*"],
  },
  experimental: {
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
