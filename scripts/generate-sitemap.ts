// Runs before `vite dev` and `vite build` (predev/prebuild hooks); writes public/sitemap.xml.

import { writeFileSync } from "fs";
import { resolve } from "path";

const BASE_URL = "https://algoinsight.in";

interface SitemapEntry {
  path: string;
  lastmod?: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
}

const entries: SitemapEntry[] = [
  { path: "/", changefreq: "weekly", priority: "1.0" },
  { path: "/login", changefreq: "monthly", priority: "0.8" },
  { path: "/portfolio", changefreq: "weekly", priority: "0.6" },
  { path: "/portfolio/performance", changefreq: "weekly", priority: "0.5" },
  { path: "/portfolio/stocks/performance", changefreq: "weekly", priority: "0.5" },
  { path: "/portfolio/crypto/performance", changefreq: "weekly", priority: "0.5" },
  { path: "/crypto", changefreq: "weekly", priority: "0.6" },
  { path: "/charts", changefreq: "weekly", priority: "0.6" },
  { path: "/backtest", changefreq: "monthly", priority: "0.6" },
  { path: "/strategy-builder", changefreq: "monthly", priority: "0.6" },
  { path: "/sip", changefreq: "monthly", priority: "0.6" },
  { path: "/credits", changefreq: "monthly", priority: "0.5" },
  { path: "/profile", changefreq: "monthly", priority: "0.4" },
  { path: "/settings", changefreq: "monthly", priority: "0.4" },
  { path: "/recommendations", changefreq: "weekly", priority: "0.6" },
  { path: "/gainers", changefreq: "daily", priority: "0.6" },
  { path: "/losers", changefreq: "daily", priority: "0.6" },
  { path: "/us-market", changefreq: "weekly", priority: "0.6" },
  { path: "/crypto-recommendations", changefreq: "weekly", priority: "0.6" },
  { path: "/privacy", changefreq: "yearly", priority: "0.3" },
  { path: "/terms", changefreq: "yearly", priority: "0.3" },
  { path: "/disclaimer", changefreq: "yearly", priority: "0.3" },
];

function generateSitemap(entries: SitemapEntry[]) {
  const today = new Date().toISOString().split("T")[0];
  const urls = entries.map((e) =>
    [
      `  <url>`,
      `    <loc>${BASE_URL}${e.path}</loc>`,
      `    <lastmod>${e.lastmod ?? today}</lastmod>`,
      e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
      e.priority ? `    <priority>${e.priority}</priority>` : null,
      `  </url>`,
    ]
      .filter(Boolean)
      .join("\n")
  );

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...urls,
    `</urlset>`,
  ].join("\n");
}

writeFileSync(resolve("public/sitemap.xml"), generateSitemap(entries));
console.log(`sitemap.xml written (${entries.length} entries)`);
