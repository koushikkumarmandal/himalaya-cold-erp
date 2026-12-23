import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "Himalaya Cold Storage ERP", template: "%s · Himalaya Cold Storage ERP" },
  description: "Complete potato cold storage management — farmers, bonds, loading, releases, packets, billing, loans, workforce and reports.",
  applicationName: "Himalaya Cold Storage ERP",
};

export const viewport: Viewport = {
  themeColor: "#0f1b33",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
