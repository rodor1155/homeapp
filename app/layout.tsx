import type { Metadata, Viewport } from "next";
import { Fraunces, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import HearthAnalytics from "@/components/HearthAnalytics";
import "./globals.css";
import NativeExternalLinks from "@/components/NativeExternalLinks";
import NativeOAuthListener from "@/components/NativeOAuthListener";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import { APP_NAME } from "@/lib/brand";

// Display: a warm old-style serif with real character (for headings + the wordmark).
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  style: ["normal", "italic"],
});

// Body / UI: an honest, lightly warm grotesque with good tabular figures.
const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  variable: "--font-plex",
  display: "swap",
  weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
  weight: ["500", "600"],
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "A calm home for the paperwork that protects your household.",
  appleWebApp: {
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF7F2" },
    { media: "(prefers-color-scheme: dark)", color: "#141C2E" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${plex.variable} ${plexMono.variable}`}
    >
      <body>
        <NativeOAuthListener />
        <NativeExternalLinks />
        <ServiceWorkerRegister />
        {children}
        <HearthAnalytics />
      </body>
    </html>
  );
}
