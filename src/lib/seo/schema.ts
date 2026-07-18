// JSON-LD structured-data builders for programmatic SEO pages.
// Each helper returns a plain JS object that <script type="application/ld+json">
// serializes verbatim. All shapes conform to schema.org.

import {
  SEO_BASE_URL,
  SEO_ORG_LOGO,
  SEO_ORG_NAME,
  SEO_SITE_NAME,
} from "./seoConfig";

export interface FaqItem {
  q: string;
  a: string;
}

export interface BreadcrumbCrumb {
  name: string;
  url: string;
}

export function organizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SEO_ORG_NAME,
    url: SEO_BASE_URL,
    logo: SEO_ORG_LOGO,
    sameAs: ["https://play.google.com/store/apps/details?id=com.algo.insight"],
  };
}

export function websiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SEO_SITE_NAME,
    url: SEO_BASE_URL,
    potentialAction: {
      "@type": "SearchAction",
      target: `${SEO_BASE_URL}/search?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function breadcrumbSchema(crumbs: BreadcrumbCrumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.url,
    })),
  };
}

export function faqSchema(items: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({
      "@type": "Question",
      name: i.q,
      acceptedAnswer: { "@type": "Answer", text: i.a },
    })),
  };
}

export function articleSchema(opts: {
  headline: string;
  description: string;
  url: string;
  datePublished?: string;
  dateModified?: string;
  image?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: opts.headline,
    description: opts.description,
    mainEntityOfPage: opts.url,
    datePublished: opts.datePublished ?? new Date().toISOString(),
    dateModified: opts.dateModified ?? new Date().toISOString(),
    author: { "@type": "Organization", name: SEO_ORG_NAME },
    publisher: {
      "@type": "Organization",
      name: SEO_ORG_NAME,
      logo: { "@type": "ImageObject", url: SEO_ORG_LOGO },
    },
    ...(opts.image ? { image: opts.image } : {}),
  };
}

export function financialProductSchema(opts: {
  name: string;
  ticker: string;
  description: string;
  url: string;
  exchange?: string;
  currency?: string;
  price?: number;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "FinancialProduct",
    name: opts.name,
    description: opts.description,
    url: opts.url,
    provider: { "@type": "Organization", name: SEO_ORG_NAME },
    identifier: opts.ticker,
    ...(opts.exchange ? { category: opts.exchange } : {}),
    ...(opts.price !== undefined && opts.currency
      ? {
          offers: {
            "@type": "Offer",
            price: opts.price,
            priceCurrency: opts.currency,
          },
        }
      : {}),
  };
}

/** Render a JSON-LD blob suitable for `<script type="application/ld+json">`. */
export function jsonLd(schema: object | object[]): string {
  return JSON.stringify(schema);
}
