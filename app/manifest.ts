import type { MetadataRoute } from "next";
import { description, name, themeColor } from "./brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name,
    short_name: "i-sofa",
    description,
    lang: "pl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: themeColor,
    background_color: "#ffffff",
    icons: [
      { src: "/isofa/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/isofa/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/isofa/app-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
