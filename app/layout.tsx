import { cookies } from "next/headers";
import { telemetryRunScope } from "@/lib/telemetryRuntime";
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import { createHash } from "node:crypto";
import { getSessionId, getTokenCookie } from "@/lib/salesforce/token";
import { SfInstanceProvider } from "@/components/horizon/SfInstanceProvider";
import { ThemeProvider } from "@/lib/client/ThemeProvider";

export const metadata: Metadata = {
  title: "Horizon",
  description:
    "The headless home page for the relationship banker. Built on Salesforce Headless 360.",
  applicationName: "Horizon",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0A0B0D",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const sf = await getTokenCookie();
  const telemetryScope = sf ? createHash("sha256").update(JSON.stringify([sf.user_id,await getSessionId(), ...telemetryRunScope(await cookies())])).digest("hex") : undefined;
  return (
    <html data-telemetry-scope={telemetryScope} lang="en" suppressHydrationWarning className="dark" data-observatory={sf ? "true" : undefined}>
      <body className="bg-bg text-text min-h-dvh pb-[env(safe-area-inset-bottom,0px)]">
        {/*
          Loads synchronously before interactive hydration so first paint sees
          the correct `[data-theme]` overrides. Implemented as a static asset to
          satisfy eslint (no raw sync script tags in JSX).
        */}
        <Script src="/observatory/feed.js" strategy="beforeInteractive" />
        <Script src="/hz-theme-boot.js" strategy="beforeInteractive" />
        <ThemeProvider>
          <SfInstanceProvider instanceUrl={sf?.instance_url ?? null}>
            {children}
          </SfInstanceProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
