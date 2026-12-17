import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import { GlobalMobileBottomNav } from "./components/GlobalMobileBottomNav";
import { versionedStaticAssetUrl } from "../src/lib/dancr/static-asset-cache.mjs";
import { androidDeviceClassScript } from "../src/lib/security/android-device-script.mjs";
import DashboardAndroidPaint from "./components/DashboardAndroidPaint";
import "./components/dashboard-tokens.css";
import "./components/dashboard-consistency.css";
import "../public/dancr-typography.v1.css";
import "../public/dancr-brand-tokens.v1.css";
import "../public/dancr-palette.v1.css";
import "../public/dancr-button-system.v1.css";
import "../public/dancr-aesthetic.v1.css";
import "../public/dancr-feedback.v1.css";
import "../public/dancr-status-pages.v1.css";
import "../public/dancr-account-forms.v1.css";
import "../public/dancr-ui-consistency.v1.css";
import "./components/dashboard-menu.css";
import "../public/dancr-auth.v1.css";
import "../public/dancr-checkboxes.v1.css";
import "../public/third-party-social-link-warning.css";
import "../public/mydancr-push-invitations.css";
import "../public/venue-brand-themes.css";
import "../public/club-logos.css";
import "../public/dancer-identity-badge.css";

export const metadata: Metadata = {
  title: "mydancr",
  description: "Choose your city. See who's working now.",
  applicationName: "mydancr",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: versionedStaticAssetUrl("/mydancr-icon.svg"),
    apple: { url: versionedStaticAssetUrl("/mydancr-icon-180.png"), sizes: "180x180", type: "image/png" },
  },
  metadataBase: new URL("https://www.mydancr.com"),
  openGraph: {
    title: "mydancr",
    description: "Choose your city. See who's working now.",
    siteName: "mydancr",
    url: "https://www.mydancr.com",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "mydancr",
    description: "Choose your city. See who's working now.",
  },
  appleWebApp: {
    title: "mydancr",
    capable: true,
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" style={{ colorScheme: "only dark", backgroundColor: "var(--dancr-color-background, #000000)", color: "var(--dancr-color-text-primary, #f5f3f7)" }} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="dark" />
      </head>
      <Script src={versionedStaticAssetUrl("/mydancr-api-transport.js")} strategy="beforeInteractive" />
      <body className="dancr-button-system" suppressHydrationWarning>
        <script
          dangerouslySetInnerHTML={{ __html: androidDeviceClassScript }}
          id="dancr-android-device-classes"
        />
        {children}
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
          <defs>
            <filter id="auth-brand-violet" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="0 0 0 0 .427451  0 0 0 0 .156863  0 0 0 0 1  0 0 0 1 0" />
            </filter>
            <filter id="progress-complete-green" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="0 0 0 0 .196078  0 0 0 0 .835294  0 0 0 0 .513725  0 0 0 1 0" />
            </filter>
            <filter id="profile-label-violet" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="0 0 0 0 .650980  0 0 0 0 .533333  0 0 0 0 1  0 0 0 1 0" />
            </filter>
            <filter id="identity-badge-blue" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="0 0 0 0 .145098  0 0 0 0 .388235  0 0 0 0 .921569  0 0 0 1 0" />
            </filter>
            <filter id="dashboard-count-ink" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="0 0 0 0 .960784  0 0 0 0 .725490  0 0 0 0 .258824  0 0 0 1 0" />
            </filter>
            <filter id="dashboard-delete-ink" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 .450980  0 0 0 0 .490196  0 0 0 1 0" />
            </filter>
          </defs>
        </svg>
        <DashboardAndroidPaint />
        <GlobalMobileBottomNav />
        <script defer src={versionedStaticAssetUrl("/dancer-identity-badge.js")} />
        <script defer src={versionedStaticAssetUrl("/club-logos.js")} />
        <script defer src={versionedStaticAssetUrl("/dancer-content-visibility.js")} />
        <script defer src={versionedStaticAssetUrl("/mydancr-push-invitations.js")} data-device-module={versionedStaticAssetUrl("/mydancr-push-device.js")} />
        {process.env.NODE_ENV === 'production' && <script defer src={versionedStaticAssetUrl('/mydancr-performance.js')} data-release={process.env.VERCEL_GIT_COMMIT_SHA} />}
        <script defer id="mydancr-third-party-social-link-warning" src={versionedStaticAssetUrl("/third-party-social-link-warning.js")} />
      </body>
    </html>
  );
}
