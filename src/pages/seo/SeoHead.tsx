// Reusable Helmet block used by every SEO landing page. Sets title,
// description, canonical, OG, Twitter, and stacks JSON-LD blobs. Falls back
// to sitewide defaults when a page omits a field.

import { Helmet } from "react-helmet-async";
import { jsonLd } from "@/lib/seo/schema";
import { canonicalUrl, SEO_DEFAULT_OG_IMAGE, SEO_SITE_NAME } from "@/lib/seo/seoConfig";

interface SeoHeadProps {
  title: string;
  description: string;
  pathname: string;
  image?: string;
  noindex?: boolean;
  schemas?: object[];
  articleModified?: string;
}

export function SeoHead({
  title,
  description,
  pathname,
  image = SEO_DEFAULT_OG_IMAGE,
  noindex = false,
  schemas = [],
  articleModified,
}: SeoHeadProps) {
  const url = canonicalUrl(pathname);
  return (
    <Helmet>
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      {noindex && <meta name="robots" content="noindex,follow" />}

      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:type" content="article" />
      <meta property="og:site_name" content={SEO_SITE_NAME} />
      <meta property="og:image" content={image} />

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={image} />

      {articleModified && <meta property="article:modified_time" content={articleModified} />}

      {schemas.map((s, i) => (
        <script key={i} type="application/ld+json">{jsonLd(s)}</script>
      ))}
    </Helmet>
  );
}
