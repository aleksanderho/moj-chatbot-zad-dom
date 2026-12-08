import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "i-sofa — meble tapicerowane i Twój doradca",
  description: "Szukasz sofy, narożnika lub fotela? Porozmawiaj z doradcą i-sofa o wymiarach, funkcji spania i tkaninach do Twojego wnętrza.",
  openGraph: {
    title: "i-sofa — meble do Twojego odpoczynku",
    description: "Sofy, narożniki, fotele. Zacznij wybór mebla od rozmowy z doradcą i-sofa.",
    locale: "pl_PL",
    type: "website",
  },
  other: { "page-type": "product", "site-kind": "other" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="pl" data-type="product"><body>{children}</body></html>;
}
