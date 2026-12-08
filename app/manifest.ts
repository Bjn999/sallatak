import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "سلتك (Sallatak) — منصتك لإنشاء متجرك الإلكتروني",
    short_name: "سلتك",
    description:
      "منصة متكاملة لإنشاء المتاجر الإلكترونية وإدارة المخزون والطلبات والعملاء بسهولة.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    dir: "rtl",
    lang: "ar",
    background_color: "#f8fafc",
    theme_color: "#059669",
    categories: ["shopping", "business"],
    icons: [
      {
        src: "/brand-logos/icon-png/sallatak-icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand-logos/icon-png/sallatak-icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/brand-logos/icon-png/sallatak-icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand-logos/icon-png/sallatak-icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "لوحة التحكم",
        short_name: "لوحة التحكم",
        url: "/dashboard",
        icons: [
          {
            src: "/brand-logos/icon-png/sallatak-icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
        ],
      },
      {
        name: "الطلبات",
        short_name: "الطلبات",
        url: "/dashboard/orders",
        icons: [
          {
            src: "/brand-logos/icon-png/sallatak-icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
        ],
      },
      {
        name: "المخزون",
        short_name: "المخزون",
        url: "/dashboard/products",
        icons: [
          {
            src: "/brand-logos/icon-png/sallatak-icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
        ],
      },
    ],
  };
}
