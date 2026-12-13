import type { Metadata, Viewport } from "next";
import { description, headline, name, themeColor } from "./brand";
import NavigationStatus from "./navigation-status";
import "./globals.css";

const title = `${name} | ${headline}`;
const productionDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  (productionDomain ? `https://${productionDomain}` : "http://127.0.0.1:3000");

export const viewport: Viewport = { colorScheme: "light dark", themeColor };
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: name,
  appleWebApp: { capable: true, title: name, statusBarStyle: "default" },
  title,
  description,
  openGraph: {
    siteName: name,
    title,
    description,
    locale: "pl_PL",
    type: "website",
  },
  other: { "page-type": "software", "site-kind": "software" },
};

// Execute before the body is painted, even when the page itself is streamed.
const initialTheme = `(() => {
  let theme;
  try { theme = localStorage.getItem("isofa-theme"); } catch {}
  if (theme !== "dark" && theme !== "light") {
    theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.dataset.theme = theme;
})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl" data-type="software" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: initialTheme }} /></head>
      <body>{children}<NavigationStatus /></body>
    </html>
  );
}
