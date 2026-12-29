import "@/styles/globals.css";
import "@/styles/board.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AccountDialog } from "@/components/Common/AccountDialog";
import { WorkspaceTheme } from "@/components/Common/WorkspaceTheme";

const description = "Sketch plans, map workflows, and work together live on a shared whiteboard. No account needed.";

export const metadata: Metadata = {
  title: "Canvas Flow",
  description,
  // What chat apps show for a link. The picture is opengraph-image.png, drawn by scripts/link-previews.mjs.
  // There is no url here on purpose: apps would open that address instead of the link that was shared.
  openGraph: { type: "website", siteName: "Canvas Flow", title: "Canvas Flow: where ideas take shape", description },
  twitter: { card: "summary_large_image" },
  // Google sign-in needs to see which site it is on. Other sites only get the origin, never a board link.
  referrer: "strict-origin-when-cross-origin",
  icons: {
    icon: [
      { url: "/favicon.ico?v=cf4", sizes: "any" },
      { url: "/icon.png?v=cf4", type: "image/png", sizes: "192x192" },
      { url: "/icon.svg?v=cf4", type: "image/svg+xml" }
    ],
    shortcut: "/favicon.ico?v=cf4",
    apple: "/apple-touch-icon.png?v=cf4"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Pinch-to-zoom allowed for mobile accessibility
  themeColor: "#0e0b18"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <link rel="icon" href="/favicon.ico?v=cf4" sizes="any" />
        <link rel="icon" href="/icon.png?v=cf4" type="image/png" sizes="192x192" />
        <link rel="icon" href="/icon.svg?v=cf4" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=cf4" />
      </head>
      <body>
        <WorkspaceTheme />
        {children}
        <AccountDialog />
      </body>
    </html>
  );
}

