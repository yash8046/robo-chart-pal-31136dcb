/**
 * AssetResearchNotes — in-app rendering of the same research copy that powers
 * the public research pages (src/lib/seo/contentBuilder.ts). Shown on Stock and
 * Crypto detail pages below AI Insight and just above "Discover More".
 *
 * No network calls: the text is generated locally from the live snapshot the
 * page already holds. Compliance: contentBuilder is strictly observational
 * (BULLISH / BEARISH / NEUTRAL BIAS only, no targets, no recommendations).
 */
import { memo, useMemo, useState } from 'react';
import { ChevronDown, FileText } from 'lucide-react';
import { buildAssetContent, type AssetOverviewData } from '@/lib/seo/contentBuilder';

interface Props {
  asset: AssetOverviewData;
}

const AssetResearchNotes = memo(function AssetResearchNotes({ asset }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const content = useMemo(() => buildAssetContent(asset), [asset]);
  if (!asset.name || !asset.symbol) return null;

  const sections = expanded ? content.sections : content.sections.slice(0, 2);

  return (
    <section className="px-4 pb-5">
      <div className="rounded-[20px] border border-border/50 bg-card/50 backdrop-blur-sm overflow-hidden">
        <div className="flex items-center gap-2 px-4 pt-4 pb-1">
          <FileText className="w-3.5 h-3.5 text-primary/70" />
          <h3 className="text-[11px] font-semibold text-foreground/70 uppercase tracking-[0.14em]">
            Research notes
          </h3>
        </div>

        <div className="px-4 pb-4 space-y-4">
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">{content.intro}</p>

          {sections.map((s) => (
            <div key={s.heading} className="space-y-1.5">
              <h4 className="text-[13px] font-semibold text-foreground">{s.heading}</h4>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{s.body}</p>
            </div>
          ))}

          {expanded && content.faqs.length > 0 && (
            <div className="space-y-2 pt-1">
              <h4 className="text-[13px] font-semibold text-foreground">Frequently asked</h4>
              {content.faqs.map((f, i) => (
                <div key={f.q} className="rounded-2xl bg-background/50 border border-border/40 overflow-hidden">
                  <button
                    onClick={() => setOpenFaq(openFaq === i ? null : i)}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left min-h-[44px]"
                  >
                    <span className="text-[12.5px] font-medium text-foreground">{f.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-muted-foreground/60 transition-transform ${openFaq === i ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {openFaq === i && (
                    <p className="px-3.5 pb-3 text-[12.5px] leading-relaxed text-muted-foreground">{f.a}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => setExpanded((v) => !v)}
            className="w-full min-h-[44px] rounded-2xl border border-border/50 bg-background/50 text-[12.5px] font-semibold text-foreground/80 active:scale-[0.99] transition-transform"
          >
            {expanded ? 'Show less' : 'Read full research'}
          </button>
        </div>
      </div>
    </section>
  );
});

export default AssetResearchNotes;
