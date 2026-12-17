import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AppProvider } from "@/components/app-provider";
import { BottomNav } from "@/components/bottom-nav";
import { FleetInviteBanner } from "@/components/drivers/fleet-invites";
import { Header } from "@/components/header";
import { I18nProvider } from "@/components/i18n-provider";
import { NativeShell } from "@/components/native-shell";
import { Onboarding } from "@/components/onboarding";
import { PromoPopup } from "@/components/promo-popup";
import { ResumeGuard } from "@/components/resume-guard";
import { Splash } from "@/components/splash";
import { StationsAppGate } from "@/components/stations-app-gate";
import { THEME_BOOT_SCRIPT, ThemeController } from "@/components/theme-controller";
import { ToastProvider } from "@/components/ui";
import "./globals.css";
import { WebVitals } from "@/components/web-vitals";

// Fonts are bundled with the app so the build never has to reach Google Fonts.
const inter = localFont({
  variable: "--font-inter",
  src: [
    { path: "./fonts/inter-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/inter-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
});
const poppins = localFont({
  variable: "--font-poppins",
  src: [
    { path: "./fonts/poppins-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/poppins-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://app.poinderecharge.com"),
  title: "poinderecharge",
  description: "Trouvez la station de recharge ou d'échange de batterie la plus proche à Lomé.",
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    url: "https://app.poinderecharge.com",
    siteName: "poinderecharge",
    locale: "fr_TG",
    images: ["/icon-512.png"],
  },
  appleWebApp: { capable: true, title: "poinderecharge", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Browser bar: brand green in light mode, forest in dark mode.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1DB954" },
    { media: "(prefers-color-scheme: dark)", color: "#0B3B2E" },
  ],
  width: "device-width",
  initialScale: 1,
  // Edge to edge in the iOS/Android app; globals.css keeps content clear of the notch and home bar.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${inter.variable} ${poppins.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="flex h-full flex-col">
        <I18nProvider>
          <AppProvider>
            <ToastProvider>
              <ThemeController />
              <NativeShell />
              <ResumeGuard />
              <Header />
              <FleetInviteBanner />
              <main className="flex min-h-0 flex-1 flex-col">
                <StationsAppGate>{children}</StationsAppGate>
              </main>
              <BottomNav />
              <PromoPopup />
              <Onboarding />
              <Splash />
              <WebVitals />
            </ToastProvider>
          </AppProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
