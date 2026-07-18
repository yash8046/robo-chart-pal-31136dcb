// Small presentational primitives shared across SEO pages: internal-link
// grids, FAQ accordion, section blocks, related-asset cards. Everything is
// server-friendly (no browser-only APIs at module scope) so it renders
// during prerender.

import { Link } from "react-router-dom";
import type { InternalLink } from "@/lib/seo/relatedLinks";
import type { FaqItem } from "@/lib/seo/schema";
import type { BuiltSection } from "@/lib/seo/contentBuilder";

export function SeoSection({ heading, id, children }: { heading: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-8">
      <h2 className="text-xl font-semibold tracking-tight mb-3">{heading}</h2>
      <div className="prose prose-sm dark:prose-invert max-w-none text-muted-foreground">{children}</div>
    </section>
  );
}

export function SeoContentSections({ sections }: { sections: BuiltSection[] }) {
  return (
    <>
      {sections.map((s) => (
        <SeoSection key={s.heading} heading={s.heading}>
          <p>{s.body}</p>
        </SeoSection>
      ))}
    </>
  );
}

export function InternalLinkGrid({
  heading,
  items,
  id,
}: {
  heading: string;
  items: InternalLink[];
  id?: string;
}) {
  if (items.length === 0) return null;
  return (
    <section id={id} className="mt-8">
      <h2 className="text-xl font-semibold tracking-tight mb-3">{heading}</h2>
      <ul className="grid grid-cols-2 md:grid-cols-3 gap-2">
        {items.map((l) => (
          <li key={l.href}>
            <Link
              to={l.href}
              className="block rounded-md border border-border/60 px-3 py-2 hover:bg-muted/50 transition"
            >
              <div className="text-sm font-medium">{l.label}</div>
              {l.sub && <div className="text-xs text-muted-foreground">{l.sub}</div>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FaqBlock({ items, id }: { items: FaqItem[]; id?: string }) {
  return (
    <section id={id} className="mt-10">
      <h2 className="text-xl font-semibold tracking-tight mb-3">Frequently asked questions</h2>
      <div className="space-y-3">
        {items.map((f, i) => (
          <details key={i} className="rounded-md border border-border/60 px-4 py-3 open:bg-muted/30">
            <summary className="cursor-pointer font-medium">{f.q}</summary>
            <p className="mt-2 text-sm text-muted-foreground">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function StatGrid({ items }: { items: { label: string; value: string }[] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
      {items.map((s) => (
        <div key={s.label} className="rounded-md border border-border/60 px-3 py-2">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{s.label}</div>
          <div className="text-sm font-semibold mt-0.5">{s.value}</div>
        </div>
      ))}
    </div>
  );
}
